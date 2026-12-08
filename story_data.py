"""Build the data shared by the editor, detail pages and saved views."""
from collections import defaultdict
from datetime import date

from sqlalchemy import select

import models as m
import schemas as s


def sort_events(events):
    by_id = {event.id: event for event in events}
    followers = defaultdict(list)
    first = []
    for event in events:
        if event.after_event_id in by_id:
            followers[event.after_event_id].append(event)
        else:
            first.append(event)
    date_key = lambda event: (event.event_date is None, event.event_date or date.max, event.id)
    pending = list(reversed(sorted(first, key=date_key)))
    ordered = []
    while pending:
        event = pending.pop()
        ordered.append(event)
        pending.extend(reversed(sorted(followers.get(event.id, ()), key=date_key)))
    return ordered


def event_outputs(db, universe_id, *, event_id=None):
    tracks = defaultdict(list)
    query = (
        select(m.EventPlotline.event_id, m.EventPlotline.plotline_id)
        .join(m.Event)
        .where(m.Event.universe_id == universe_id)
        .order_by(m.EventPlotline.plotline_id)
    )
    events = select(m.Event).where(m.Event.universe_id == universe_id)
    if event_id is not None:
        query = query.where(m.EventPlotline.event_id == event_id)
        events = events.where(m.Event.id == event_id)
    for item_id, plotline_id in db.execute(query):
        tracks[item_id].append(plotline_id)
    return [
        s.EventOut.model_validate(event).model_copy(update={"plotline_ids": tracks[event.id]})
        for event in sort_events(list(db.scalars(events)))
    ]


def build_workspace(db, universe, *, portrait_ids=True):
    world_id = universe.id
    characters = list(db.scalars(select(m.Character).where(m.Character.universe_id == world_id).order_by(m.Character.id)))
    relations = list(db.scalars(select(m.Relation).where(m.Relation.universe_id == world_id).order_by(m.Relation.id)))
    plotlines = list(db.scalars(select(m.Plotline).where(m.Plotline.universe_id == world_id).order_by(m.Plotline.id)))
    layouts = {"characters": {}, "all": {}}
    for point in db.scalars(select(m.GraphPosition).where(m.GraphPosition.universe_id == world_id).order_by(
        m.GraphPosition.mode, m.GraphPosition.node_type, m.GraphPosition.node_id,
    )):
        layouts[point.mode][f"{point.node_type}:{point.node_id}"] = s.GraphPoint(x=point.x, y=point.y)
    portraits = []
    if portrait_ids:
        portraits = list(db.scalars(select(m.Portrait.character_id).join(m.Character).where(
            m.Character.universe_id == world_id,
        ).order_by(m.Portrait.character_id)))
    return s.Workspace(
        universe=universe, events=event_outputs(db, world_id), characters=characters, relations=relations,
        plotlines=plotlines, layouts=layouts, portrait_ids=portraits,
    )
