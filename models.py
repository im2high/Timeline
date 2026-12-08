from sqlalchemy import Column, Integer, String, Text, Date, ForeignKey, Index, LargeBinary, Float, DateTime, JSON, exists, text
from sqlalchemy.orm import column_property
from database import Base

class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True)
    username = Column(String(50), unique=True, nullable=False)
    email = Column(String(100), unique=True, nullable=False)
    password_hash = Column(String(255), nullable=False)

class Universe(Base):
    __tablename__ = "universes"
    id = Column(Integer, primary_key=True)
    title = Column(String(100), nullable=False)
    description = Column(Text)
    user_id = Column(Integer, ForeignKey("users.id"))
    created_at = Column(Date)
    default_view = Column(String(20), nullable=False, server_default=text("'timeline'"))


class UniverseCover(Base):
    __tablename__ = "universe_covers"
    universe_id = Column(Integer, ForeignKey("universes.id", ondelete="CASCADE"), primary_key=True)
    body = Column(LargeBinary, nullable=False)


Universe.has_cover = column_property(
    exists().where(UniverseCover.universe_id == Universe.id).correlate_except(UniverseCover)
)


class Event(Base):
    __tablename__ = "events"
    id = Column(Integer, primary_key=True)
    universe_id = Column(Integer, ForeignKey("universes.id", ondelete="CASCADE"))
    title = Column(String(100), nullable=False)
    description = Column(Text)
    event_date = Column(Date)
    event_type = Column(String(50))
    end_date = Column(Date)
    date_label = Column(String(100))
    after_event_id = Column(Integer, ForeignKey("events.id", ondelete="SET NULL"))
    place = Column(String(100))
    author_notes = Column(Text)

class Character(Base):
    __tablename__ = "characters"
    id = Column(Integer, primary_key=True)
    universe_id = Column(Integer, ForeignKey("universes.id", ondelete="CASCADE"))
    name = Column(String(100), nullable=False)
    description = Column(Text)

class Relation(Base):
    __tablename__ = "relations"
    id = Column(Integer, primary_key=True)
    universe_id = Column(Integer, ForeignKey("universes.id", ondelete="CASCADE"))
    source_type = Column(String(20))
    source_id = Column(Integer)
    target_type = Column(String(20))
    target_id = Column(Integer)
    relation_type = Column(String(50))
    starts_on = Column(Date)
    ends_on = Column(Date)

class LoginSession(Base):
    __tablename__ = "login_sessions"
    token_hash = Column(String(64), primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    expires_at = Column(Integer, nullable=False)


class Feedback(Base):
    __tablename__ = "feedback"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    message = Column(Text, nullable=False)
    created_at = Column(Date, nullable=False)


# Install these indexes on existing databases as well as new ones.

INDEXES = (
    Index("ix_universes_owner", Universe.user_id),
    Index("ix_events_universe_date", Event.universe_id, Event.event_date, Event.id),
    Index("ix_characters_universe", Character.universe_id),
    Index("ix_relations_universe", Relation.universe_id),
    Index("ix_sessions_expiration", LoginSession.expires_at),
    Index("ix_feedback_owner", Feedback.user_id),
)


class Plotline(Base):
    __tablename__ = "plotlines"
    id = Column(Integer, primary_key=True)
    universe_id = Column(Integer, ForeignKey("universes.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(100), nullable=False)
    kind = Column(String(20), nullable=False)


class EventPlotline(Base):
    __tablename__ = "event_plotlines"
    event_id = Column(Integer, ForeignKey("events.id", ondelete="CASCADE"), primary_key=True)
    plotline_id = Column(Integer, ForeignKey("plotlines.id", ondelete="CASCADE"), primary_key=True, index=True)


class Portrait(Base):
    __tablename__ = "portraits"
    character_id = Column(Integer, ForeignKey("characters.id", ondelete="CASCADE"), primary_key=True)
    body = Column(LargeBinary, nullable=False)


class GraphPosition(Base):
    __tablename__ = "graph_positions"
    universe_id = Column(Integer, ForeignKey("universes.id", ondelete="CASCADE"), primary_key=True)
    mode = Column(String(20), primary_key=True)
    node_type = Column(String(20), primary_key=True)
    node_id = Column(Integer, primary_key=True)
    x = Column(Float, nullable=False)
    y = Column(Float, nullable=False)


class SharedView(Base):
    __tablename__ = "shared_views"
    id = Column(Integer, primary_key=True)
    universe_id = Column(Integer, ForeignKey("universes.id", ondelete="CASCADE"), nullable=False, index=True)
    token = Column(String(48), unique=True, nullable=False)
    title = Column(String(100), nullable=False)
    view = Column(String(20), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False)
    snapshot = Column(JSON, nullable=False)
