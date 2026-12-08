from datetime import date
from hashlib import sha256
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import and_, delete, func, or_, select
from sqlalchemy.orm import Session

import models as m
import schemas as s
from auth import current_user
from database import get_db
from images import decode_webp
from story_data import build_workspace, event_outputs

router = APIRouter(prefix="/api")
Db = Annotated[Session, Depends(get_db)]
Owner = Annotated[m.User, Depends(current_user)]
NODE_MODELS = {"character": m.Character, "event": m.Event}


def owned_universe(db, owner, universe_id, *, write=False, snapshot=False):
    query = select(m.Universe).where(m.Universe.id == universe_id, m.Universe.user_id == owner.id)
    if write or snapshot:
        query = query.with_for_update(read=snapshot)
    universe = db.scalar(query)
    if universe is None:
        raise HTTPException(404, "Вселенная не найдена.")
    return universe


def owned_item(db, owner, model, item_id, *, write=True):
    universe_id = db.scalar(select(model.universe_id).where(model.id == item_id))
    if universe_id is None:
        raise HTTPException(404, "Запись не найдена.")
    owned_universe(db, owner, universe_id, write=write)
    item = db.get(model, item_id)
    if item is None:
        raise HTTPException(404, "Запись не найдена.")
    return item


def save(db, item, payload=None):
    if payload:
        for key, value in payload.model_dump().items():
            setattr(item, key, value)
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


def list_items(db, model, universe_id):
    order = (model.event_date.asc().nulls_last(), model.id) if model is m.Event else (model.id,)
    return list(db.scalars(select(model).where(model.universe_id == universe_id).order_by(*order)))


def remove_node(db, owner, model, item_id, node_type):
    item = owned_item(db, owner, model, item_id)
    db.execute(delete(m.Relation).where(m.Relation.universe_id == item.universe_id, or_(
        and_(m.Relation.source_type == node_type, m.Relation.source_id == item.id),
        and_(m.Relation.target_type == node_type, m.Relation.target_id == item.id),
    )))
    db.execute(delete(m.GraphPosition).where(
        m.GraphPosition.universe_id == item.universe_id,
        m.GraphPosition.node_type == node_type, m.GraphPosition.node_id == item.id,
    ))
    db.delete(item)
    db.commit()


def validate_relation(db, universe_id, payload, existing_id=None):
    if payload.starts_on and payload.ends_on and payload.starts_on > payload.ends_on:
        raise HTTPException(422, "Конец связи должен быть не раньше её начала.")
    source = payload.source_type, payload.source_id
    target = payload.target_type, payload.target_id
    if source == target:
        raise HTTPException(422, "Выберите два разных узла.")
    for kind, node_id in (source, target):
        node = db.get(NODE_MODELS[kind], node_id)
        if node is None or node.universe_id != universe_id:
            raise HTTPException(422, "Оба узла должны принадлежать выбранной вселенной.")
    candidates = select(m.Relation).where(
        m.Relation.universe_id == universe_id,
        m.Relation.source_type == source[0], m.Relation.source_id == source[1],
        m.Relation.target_type == target[0], m.Relation.target_id == target[1],
    )
    # Compare with casefold in Python for Cyrillic on SQLite as well.
    if any(
        row.id != existing_id
        and (row.relation_type or "").casefold() == payload.relation_type.casefold()
        and (row.starts_on or date.min) <= (payload.ends_on or date.max)
        and (payload.starts_on or date.min) <= (row.ends_on or date.max)
        for row in db.scalars(candidates)
    ):
        raise HTTPException(409, "Такая направленная связь уже действует в указанный период.")


def save_event(db, event, payload):
    fields = payload.model_dump(exclude={"universe_id", "plotline_ids"})
    if event.id is not None:
        for key in ("end_date", "date_label", "after_event_id", "place", "author_notes"):
            if key not in payload.model_fields_set:
                fields[key] = getattr(event, key)
    start, end, anchor = fields["event_date"], fields["end_date"], fields["after_event_id"]
    if end and (not start or end < start):
        raise HTTPException(422, "Укажи начало периода, затем дату окончания.")
    if anchor:
        if start:
            raise HTTPException(422, "Выбери дату начала или привязку к другому событию.")
        parents = dict(db.execute(select(m.Event.id, m.Event.after_event_id).where(
            m.Event.universe_id == event.universe_id,
        )).all())
        if anchor not in parents:
            raise HTTPException(422, "Событие для привязки должно быть в этой вселенной.")
        seen = {event.id}
        while anchor is not None:
            if anchor in seen:
                raise HTTPException(422, "Эта привязка создаёт круг в хронологии.")
            seen.add(anchor)
            anchor = parents.get(anchor)

    tracks = None if payload.plotline_ids is None else set(payload.plotline_ids)
    if tracks:
        valid_tracks = set(db.scalars(select(m.Plotline.id).where(
            m.Plotline.universe_id == event.universe_id, m.Plotline.id.in_(tracks),
        )))
        if tracks != valid_tracks:
            raise HTTPException(422, "Выбери дорожки этой вселенной.")
    for key, value in fields.items():
        setattr(event, key, value)
    db.add(event)
    db.flush()
    if tracks is not None:
        db.execute(delete(m.EventPlotline).where(m.EventPlotline.event_id == event.id))
        db.add_all(m.EventPlotline(event_id=event.id, plotline_id=track) for track in tracks)
        db.flush()
    result = event_outputs(db, event.universe_id, event_id=event.id)[0]
    db.commit()
    return result



@router.get("/universes/", response_model=list[s.UniverseOut], tags=["Вселенные"])
def universes(db: Db, owner: Owner):
    return list(db.scalars(select(m.Universe).where(m.Universe.user_id == owner.id).order_by(m.Universe.id)))


@router.post("/universes/", response_model=s.UniverseOut, tags=["Вселенные"])
def create_universe(payload: s.UniverseCreate, db: Db, owner: Owner):
    return save(db, m.Universe(user_id=owner.id, created_at=date.today(), **payload.model_dump()))


@router.get("/universes/{universe_id}", response_model=s.UniverseOut, tags=["Вселенные"])
def get_universe(universe_id: int, db: Db, owner: Owner):
    return owned_universe(db, owner, universe_id)


@router.put("/universes/{universe_id}", response_model=s.UniverseOut, tags=["Вселенные"])
def update_universe(universe_id: int, payload: s.UniverseEdit, db: Db, owner: Owner):
    universe = owned_universe(db, owner, universe_id, write=True)
    if "cover_content" in payload.model_fields_set:
        if payload.cover_content is None:
            db.execute(delete(m.UniverseCover).where(m.UniverseCover.universe_id == universe_id))
        else:
            db.merge(m.UniverseCover(universe_id=universe_id, body=decode_webp(payload.cover_content)))
    universe.title = payload.title
    universe.description = payload.description
    if payload.default_view is not None:
        universe.default_view = payload.default_view
    return save(db, universe)


@router.get("/universes/{universe_id}/cover", tags=["Вселенные"])
def universe_cover(universe_id: int, db: Db, owner: Owner):
    owned_universe(db, owner, universe_id, snapshot=True)
    cover = db.get(m.UniverseCover, universe_id)
    if cover is None:
        raise HTTPException(404, "Обложка не найдена.")
    return Response(cover.body, media_type="image/webp")


@router.delete("/universes/{universe_id}", status_code=204, tags=["Вселенные"])
def delete_universe(universe_id: int, db: Db, owner: Owner):
    db.delete(owned_universe(db, owner, universe_id, write=True))
    db.commit()


@router.get("/universes/{universe_id}/workspace", response_model=s.Workspace, tags=["Вселенные"],
            responses={304: {"description": "Представление не изменилось"}})
def workspace(universe_id: int, request: Request, db: Db, owner: Owner):
    universe = owned_universe(db, owner, universe_id, snapshot=True)
    representation = build_workspace(db, universe).model_dump_json()
    tag = '"' + sha256(representation.encode()).hexdigest() + '"'
    headers = {"ETag": tag, "Cache-Control": "private, no-cache", "Vary": "Cookie"}
    accepted = request.headers.get("if-none-match", "").split(",")
    if any(value.strip().removeprefix("W/") in {tag, "*"} for value in accepted):
        return Response(status_code=304, headers=headers)
    return Response(representation, media_type="application/json", headers=headers)


@router.get("/universes/{universe_id}/events/", response_model=list[s.EventOut], tags=["События"])
def events(universe_id: int, db: Db, owner: Owner):
    owned_universe(db, owner, universe_id)
    return event_outputs(db, universe_id)


@router.post("/events/", response_model=s.EventOut, tags=["События"])
def create_event(payload: s.EventCreate, db: Db, owner: Owner):
    owned_universe(db, owner, payload.universe_id, write=True)
    return save_event(db, m.Event(universe_id=payload.universe_id), payload)


@router.put("/events/{item_id}", response_model=s.EventOut, tags=["События"])
def update_event(item_id: int, payload: s.EventEdit, db: Db, owner: Owner):
    return save_event(db, owned_item(db, owner, m.Event, item_id), payload)


@router.delete("/events/{item_id}", status_code=204, tags=["События"])
def delete_event(item_id: int, db: Db, owner: Owner):
    remove_node(db, owner, m.Event, item_id, "event")


@router.get("/universes/{universe_id}/characters/", response_model=list[s.CharacterOut], tags=["Персонажи"])
def characters(universe_id: int, db: Db, owner: Owner):
    owned_universe(db, owner, universe_id)
    return list_items(db, m.Character, universe_id)


@router.post("/characters/", response_model=s.CharacterOut, tags=["Персонажи"])
def create_character(payload: s.CharacterCreate, db: Db, owner: Owner):
    owned_universe(db, owner, payload.universe_id, write=True)
    return save(db, m.Character(**payload.model_dump()))


@router.put("/characters/{item_id}", response_model=s.CharacterOut, tags=["Персонажи"])
def update_character(item_id: int, payload: s.CharacterEdit, db: Db, owner: Owner):
    return save(db, owned_item(db, owner, m.Character, item_id), payload)


@router.delete("/characters/{item_id}", status_code=204, tags=["Персонажи"])
def delete_character(item_id: int, db: Db, owner: Owner):
    remove_node(db, owner, m.Character, item_id, "character")


@router.get("/universes/{universe_id}/relations/", response_model=list[s.RelationOut], tags=["Связи"])
def relations(universe_id: int, db: Db, owner: Owner):
    owned_universe(db, owner, universe_id)
    return list_items(db, m.Relation, universe_id)


@router.post("/relations/", response_model=s.RelationOut, status_code=201, tags=["Связи"])
def create_relation(payload: s.RelationCreate, db: Db, owner: Owner):
    owned_universe(db, owner, payload.universe_id, write=True)
    validate_relation(db, payload.universe_id, payload)
    return save(db, m.Relation(**payload.model_dump()))


@router.put("/relations/{item_id}", response_model=s.RelationOut, tags=["Связи"])
def update_relation(item_id: int, payload: s.RelationEdit, db: Db, owner: Owner):
    item = owned_item(db, owner, m.Relation, item_id)
    effective = payload.model_copy(update={
        key: getattr(item, key) for key in ("starts_on", "ends_on") if key not in payload.model_fields_set
    })
    validate_relation(db, item.universe_id, effective, item.id)
    return save(db, item, effective)


@router.delete("/relations/{item_id}", status_code=204, tags=["Связи"])
def delete_relation(item_id: int, db: Db, owner: Owner):
    db.delete(owned_item(db, owner, m.Relation, item_id))
    db.commit()


@router.post("/demo", response_model=s.UniverseOut, status_code=201, tags=["Вселенные"])
def create_demo(db: Db, owner: Owner, example: Literal["aurora", "dune"] = "aurora"):
    from demo import populate_demo
    return populate_demo(db, owner, example)


@router.get("/activity", response_model=s.ActivityOut, tags=["Обратная связь"])
def activity(db: Db, owner: Owner):
    owned = select(m.Universe.id).where(m.Universe.user_id == owner.id)
    counts = {"universes": db.scalar(select(func.count()).select_from(owned.subquery()))}
    for model in (m.Event, m.Character, m.Relation):
        counts[model.__tablename__] = db.scalar(select(func.count()).where(model.universe_id.in_(owned)))
    counts["feedback"] = db.scalar(select(func.count()).where(m.Feedback.user_id == owner.id))
    return counts


@router.get("/feedback", response_model=list[s.FeedbackOut], tags=["Обратная связь"])
def feedback(db: Db, owner: Owner):
    return list(db.scalars(select(m.Feedback).where(m.Feedback.user_id == owner.id).order_by(m.Feedback.id.desc())))


@router.post("/feedback", response_model=s.FeedbackOut, status_code=201, tags=["Обратная связь"])
def create_feedback(payload: s.FeedbackCreate, db: Db, owner: Owner):
    return save(db, m.Feedback(user_id=owner.id, created_at=date.today(), message=payload.message))
