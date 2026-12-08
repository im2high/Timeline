from datetime import date

from dune_demo import populate_dune_demo
from models import Character, Event, EventPlotline, Plotline, Relation, Universe


def populate_demo(db, owner, example="aurora"):
    populate = populate_dune_demo if example == "dune" else populate_aurora_demo
    universe = populate(db, owner)
    db.commit()
    db.refresh(universe)
    return universe


def populate_aurora_demo(db, owner):
    universe = Universe(
        user_id=owner.id, created_at=date.today(), title="Архипелаг Аврора",
        description="Острова над облаками, древние маяки и экспедиции, меняющие карту мира.",
    )
    db.add(universe)
    db.flush()
    events = [
        ("Первый сигнал", "Маяк на острове Норд впервые заговорил после столетий тишины.", "Открытие", 2164, 4, 18),
        ("Союз картографов", "Четыре острова подписали договор об общей карте воздушных путей.", "Политика", 2166, 9, 3),
        ("Ночь белых штормов", "Буря оборвала связь между островами. Караваны искали новый маршрут.", "Катастрофа", 2171, 11, 21),
        ("Экспедиция за облака", "Команда «Севера» пересекла облачную границу и нашла забытый остров.", "Экспедиция", 2173, 2, 15),
    ]
    event_nodes = [
        Event(universe_id=universe.id, title=title, description=description,
              event_date=date(y, m, d), event_type=kind)
        for title, description, kind, y, m, d in events
    ]
    people = [
        ("Лира Вейл", "Картограф и капитан исследовательского судна «Север»."),
        ("Элиан Мор", "Хранитель маяка Норд, исследует древние сигналы."),
        ("Мира Эш", "Инженер, восстановившая связь после белых штормов."),
        ("Рен Соль", "Проводник караванов, соперничает с Лирой за новые маршруты."),
    ]
    characters = [Character(universe_id=universe.id, name=name, description=desc) for name, desc in people]
    event_nodes[0].place = "Маяк Норд"
    event_nodes[2].date_label = "Зима 2171"
    event_nodes[2].place = "Воздушные пути между островами"
    event_nodes[3].end_date = date(2173, 3, 8)
    event_nodes[3].place = "За облачной границей"
    event_nodes[3].author_notes = "Уточнить, какой остров первым появляется на карте Лиры."
    tracks = [
        Plotline(universe_id=universe.id, title="Тайна маяка", kind="story"),
        Plotline(universe_id=universe.id, title="Лира Вейл", kind="character"),
        Plotline(universe_id=universe.id, title="Союз картографов", kind="faction"),
    ]
    db.add_all([*event_nodes, *characters, *tracks])
    db.flush()
    db.add_all(EventPlotline(event_id=event_nodes[event].id, plotline_id=tracks[track].id)
               for event, track in [(0, 0), (1, 1), (1, 2), (2, 2), (3, 0), (3, 1)])
    links = [
        (0, "character", characters[1], "Союзники"),
        (1, "character", characters[2], "Наставник"),
        (2, "character", characters[0], "Член экипажа"),
        (3, "character", characters[0], "Соперник"),
        (1, "event", event_nodes[0], "Обнаружил"),
        (0, "event", event_nodes[3], "Возглавила"),
    ]
    db.add_all([
        Relation(universe_id=universe.id, source_type="character", source_id=characters[source].id,
                 target_type=kind, target_id=target.id, relation_type=label,
                 starts_on={"Союзники": date(2166, 9, 3), "Член экипажа": date(2171, 11, 21),
                            "Наставник": date(2164, 4, 18)}.get(label),
                 ends_on=date(2171, 11, 20) if label == "Наставник" else None)
        for source, kind, target, label in links
    ])
    return universe
