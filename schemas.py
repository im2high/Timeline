from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints


Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Short = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]
Description = Annotated[str, StringConstraints(strip_whitespace=True, max_length=4000)]
Entity = Literal["character", "event"]
PositiveId = Annotated[int, Field(ge=1)]
PlotlineKind = Literal["story", "character", "era", "faction"]
GraphMode = Literal["characters", "all"]
ShareMode = Literal["timeline", "relations"]


class Output(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int


class UniverseCreate(BaseModel):
    title: Title
    description: Description | None = None


class UniverseEdit(UniverseCreate):
    default_view: ShareMode | None = None
    cover_content: str | None = Field(default=None, min_length=24, max_length=38_000)


class UniverseOut(Output):
    title: str
    description: str | None
    default_view: ShareMode = "timeline"
    has_cover: bool = False


class EventEdit(BaseModel):
    title: Title
    description: Description | None = None
    event_date: date | None = None
    event_type: Short | None = None
    end_date: date | None = None
    date_label: Title | None = None
    after_event_id: int | None = Field(default=None, ge=1)
    place: Title | None = None
    author_notes: Description | None = None
    plotline_ids: list[PositiveId] | None = Field(default=None, max_length=30)


class EventCreate(EventEdit):
    universe_id: int = Field(gt=0)


class EventOut(Output):
    universe_id: int
    title: str
    description: str | None
    event_date: date | None
    event_type: str | None
    end_date: date | None = None
    date_label: str | None = None
    after_event_id: int | None = None
    place: str | None = None
    author_notes: str | None = None
    plotline_ids: list[PositiveId] = Field(default_factory=list)


class CharacterEdit(BaseModel):
    name: Title
    description: Description | None = None


class CharacterCreate(CharacterEdit):
    universe_id: int = Field(gt=0)


class CharacterOut(Output):
    universe_id: int
    name: str
    description: str | None


class RelationEdit(BaseModel):
    source_type: Entity
    source_id: int = Field(gt=0)
    target_type: Entity
    target_id: int = Field(gt=0)
    relation_type: Short
    starts_on: date | None = None
    ends_on: date | None = None


class RelationCreate(RelationEdit):
    universe_id: int = Field(gt=0)


class RelationOut(Output):
    universe_id: int
    source_type: str | None
    source_id: int | None
    target_type: str | None
    target_id: int | None
    relation_type: str | None
    starts_on: date | None = None
    ends_on: date | None = None


class PlotlineEdit(BaseModel):
    title: Title
    kind: PlotlineKind


class PlotlineOut(Output, PlotlineEdit):
    pass


class GraphPoint(BaseModel):
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)


class PositionEdit(GraphPoint):
    node_type: Entity
    node_id: PositiveId


class PortraitEdit(BaseModel):
    content: str = Field(min_length=24, max_length=56_000)


class ShareCreate(BaseModel):
    title: Title
    view: ShareMode
    event_ids: list[PositiveId] = Field(default_factory=list, max_length=1000)
    character_ids: list[PositiveId] = Field(default_factory=list, max_length=1000)
    relation_ids: list[PositiveId] = Field(default_factory=list, max_length=3000)
    as_of: date | None = None


class ShareOut(Output):
    title: str
    view: ShareMode
    token: str
    created_at: datetime


class Workspace(BaseModel):
    universe: UniverseOut
    events: list[EventOut]
    characters: list[CharacterOut]
    relations: list[RelationOut]
    plotlines: list[PlotlineOut] = Field(default_factory=list)
    layouts: dict[str, dict[str, GraphPoint]] = Field(default_factory=dict)
    portrait_ids: list[PositiveId] = Field(default_factory=list)


class Login(BaseModel):
    username: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=50)]
    password: str = Field(min_length=8, max_length=128)


class Register(Login):
    email: Annotated[str, StringConstraints(
        strip_whitespace=True, max_length=100, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$"
    )]


class AccountOut(Output):
    username: str


class FeedbackCreate(BaseModel):
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=1500)]


class FeedbackOut(FeedbackCreate, Output):
    created_at: date


class ActivityOut(BaseModel):
    universes: int
    events: int
    characters: int
    relations: int
    feedback: int


class ServiceStatus(BaseModel):
    status: Literal["ok", "ready"]


class MetricsOut(BaseModel):
    requests: int
    errors: int
    average_ms: float
