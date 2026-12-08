"""Attach an explicitly selected, ownerless universe to an existing Timeline account."""
import argparse

from sqlalchemy import select

from database import SessionLocal, initialize
from models import Universe, User


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("universe_id", type=int)
    parser.add_argument("username")
    args = parser.parse_args()
    initialize()
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.username == args.username.casefold()))
        universe = db.scalar(select(Universe).where(Universe.id == args.universe_id).with_for_update())
        if user is None or universe is None:
            parser.exit(1, "Указанный аккаунт или вселенная не существует.\n")
        if universe.user_id is not None:
            parser.exit(1, "У вселенной уже есть владелец.\n")
        universe.user_id = user.id
        db.commit()
    print(f"Вселенная №{args.universe_id} привязана к аккаунту.")


if __name__ == "__main__":
    main()
