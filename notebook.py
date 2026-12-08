"""Plotlines, portraits, saved layouts and private-by-default publishing."""
import secrets
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, HTTPException, Path, Response
from sqlalchemy import delete, select

import models as m
import schemas as s
from images import decode_webp
from story_data import build_workspace
from workspace import Db, NODE_MODELS, Owner, owned_item, owned_universe, save

router = APIRouter(prefix="/api")
ShareToken = Annotated[str, Path(pattern=r"^[A-Za-z0-9_-]{32}$")]


def validate_plotline(db, universe_id, payload, existing_id=None):
    rows = db.scalars(select(m.Plotline).where(m.Plotline.universe_id == universe_id))
    if any(row.id != existing_id and row.kind == payload.kind and row.title.casefold() == payload.title.casefold()
           for row in rows):
        raise HTTPException(409, "Дорожка с таким названием уже существует.")


@router.post("/universes/{world_id}/plotlines", response_model=s.PlotlineOut, status_code=201, tags=["Дорожки"])
def create_plotline(world_id: int, payload: s.PlotlineEdit, db: Db, owner: Owner):
    owned_universe(db, owner, world_id, write=True)
    validate_plotline(db, world_id, payload)
    return save(db, m.Plotline(universe_id=world_id), payload)


@router.put("/plotlines/{item_id}", response_model=s.PlotlineOut, tags=["Дорожки"])
def update_plotline(item_id: int, payload: s.PlotlineEdit, db: Db, owner: Owner):
    item = owned_item(db, owner, m.Plotline, item_id)
    validate_plotline(db, item.universe_id, payload, item.id)
    return save(db, item, payload)


@router.delete("/plotlines/{item_id}", status_code=204, tags=["Дорожки"])
def delete_plotline(item_id: int, db: Db, owner: Owner):
    db.delete(owned_item(db, owner, m.Plotline, item_id))
    db.commit()


@router.get("/characters/{item_id}/portrait", tags=["Персонажи"])
def get_portrait(item_id: int, db: Db, owner: Owner):
    owned_item(db, owner, m.Character, item_id, write=False)
    portrait = db.get(m.Portrait, item_id)
    if portrait is None:
        raise HTTPException(404, "Портрет не найден.")
    return Response(portrait.body, media_type="image/webp")


@router.put("/characters/{item_id}/portrait", status_code=204, tags=["Персонажи"])
def update_portrait(item_id: int, payload: s.PortraitEdit, db: Db, owner: Owner):
    owned_item(db, owner, m.Character, item_id)
    db.merge(m.Portrait(character_id=item_id, body=decode_webp(payload.content)))
    db.commit()


@router.delete("/characters/{item_id}/portrait", status_code=204, tags=["Персонажи"])
def delete_portrait(item_id: int, db: Db, owner: Owner):
    owned_item(db, owner, m.Character, item_id)
    db.execute(delete(m.Portrait).where(m.Portrait.character_id == item_id))
    db.commit()


@router.put("/universes/{world_id}/graph-layout/{mode}", status_code=204, tags=["Раскладка графа"])
def position_node(world_id: int, mode: s.GraphMode, payload: s.PositionEdit, db: Db, owner: Owner):
    owned_universe(db, owner, world_id, write=True)
    node = db.get(NODE_MODELS[payload.node_type], payload.node_id)
    if node is None or node.universe_id != world_id or (mode == "characters" and payload.node_type != "character"):
        raise HTTPException(422, "Узел не входит в этот граф.")
    db.merge(m.GraphPosition(universe_id=world_id, mode=mode, **payload.model_dump()))
    db.commit()


@router.delete("/universes/{world_id}/graph-layout/{mode}", status_code=204, tags=["Раскладка графа"])
def reset_layout(world_id: int, mode: s.GraphMode, db: Db, owner: Owner):
    owned_universe(db, owner, world_id, write=True)
    db.execute(delete(m.GraphPosition).where(m.GraphPosition.universe_id == world_id, m.GraphPosition.mode == mode))
    db.commit()


def selected_items(rows, ids, message):
    picked = set(ids)
    selection = [row for row in rows if row.id in picked]
    if len(selection) != len(picked):
        raise HTTPException(422, message)
    return selection


def snapshot_for(workspace, payload):
    events = selected_items(workspace.events, payload.event_ids, "Некоторые события отсутствуют в этой вселенной.")
    people = selected_items(workspace.characters, payload.character_ids, "Некоторые персонажи отсутствуют в этой вселенной.")
    relations = selected_items(workspace.relations, payload.relation_ids, "Некоторые связи отсутствуют в этой вселенной.")
    if payload.view == "timeline" and (not events or people or relations or payload.as_of):
        raise HTTPException(422, "Для хронологии выбери только события.")
    if payload.view == "relations" and not (events or people):
        raise HTTPException(422, "Выбери хотя бы один узел графа.")
    nodes = {("event", row.id) for row in events} | {("character", row.id) for row in people}
    for edge in relations:
        if not {(edge.source_type, edge.source_id), (edge.target_type, edge.target_id)} <= nodes:
            raise HTTPException(422, "Выбери оба узла для каждой опубликованной связи.")
        if payload.as_of and (
            (edge.starts_on and edge.starts_on > payload.as_of) or (edge.ends_on and edge.ends_on < payload.as_of)
        ):
            raise HTTPException(422, "Часть связей не действует в выбранную дату.")
    event_ids = {event.id for event in events}
    mode = "all" if events else "characters"
    keys = {f"{kind}:{item_id}" for kind, item_id in nodes}

    stories = []
    for event in events:
        if payload.view == "relations":
            stories.append({"id": event.id, "title": event.title})
        else:
            public_fields = event.model_dump(mode="json", include={
                "id", "title", "description", "event_type", "event_date",
                "end_date", "date_label", "after_event_id", "place",
            })
            if public_fields["after_event_id"] not in event_ids:
                public_fields["after_event_id"] = None
            stories.append(public_fields)

    return {
        "title": payload.title,
        "view": payload.view,
        "as_of": payload.as_of.isoformat() if payload.as_of else None,
        "universe": {"title": workspace.universe.title},
        "events": stories,
        "characters": [{"id": person.id, "name": person.name} for person in people],
        "relations": [item.model_dump(mode="json") for item in relations],
        "layouts": {mode: {key: point.model_dump() for key, point in workspace.layouts[mode].items() if key in keys}},
    }



@router.get("/universes/{world_id}/shares", response_model=list[s.ShareOut], tags=["Публикации"])
def list_shares(world_id: int, db: Db, owner: Owner):
    owned_universe(db, owner, world_id)
    return list(db.scalars(select(m.SharedView).where(m.SharedView.universe_id == world_id).order_by(m.SharedView.id.desc())))


@router.post("/universes/{world_id}/shares", response_model=s.ShareOut, status_code=201, tags=["Публикации"])
def create_share(world_id: int, payload: s.ShareCreate, db: Db, owner: Owner):
    universe = owned_universe(db, owner, world_id, write=True)
    snapshot = snapshot_for(build_workspace(db, universe, portrait_ids=False), payload)
    return save(db, m.SharedView(
        universe_id=world_id, title=payload.title, view=payload.view,
        token=secrets.token_urlsafe(24), created_at=datetime.now(timezone.utc), snapshot=snapshot,
    ))


@router.delete("/shares/{item_id}", status_code=204, tags=["Публикации"])
def revoke_share(item_id: int, db: Db, owner: Owner):
    db.delete(owned_item(db, owner, m.SharedView, item_id))
    db.commit()


@router.get("/share/{token}", tags=["Публикации"])
def read_share(token: ShareToken, db: Db):
    snapshot = db.scalar(select(m.SharedView.snapshot).where(m.SharedView.token == token))
    if snapshot is None:
        raise HTTPException(404, "Ссылка отозвана или её не существует.")
    return snapshot
