"""Read aggregate usage and optionally review feedback from the database console."""
import argparse
import json

from sqlalchemy import func, select

from database import SessionLocal, initialize
from models import Character, Event, Feedback, Relation, Universe, User


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--feedback", type=int, default=0, choices=range(0, 101), metavar="0–100")
    args = parser.parse_args()
    initialize()
    with SessionLocal() as db:
        totals = {
            model.__tablename__: db.scalar(select(func.count()).select_from(model))
            for model in (User, Universe, Event, Character, Relation, Feedback)
        }
        result = {"totals": totals}
        if args.feedback:
            rows = db.scalars(select(Feedback).order_by(Feedback.id.desc()).limit(args.feedback))
            result["feedback"] = [{"date": row.created_at.isoformat(), "message": row.message} for row in rows]
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
