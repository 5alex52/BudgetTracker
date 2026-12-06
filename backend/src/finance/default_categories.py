"""Default set of categories and subcategories for each new user.

Data extracted from the demo script into a separate module: now this is not
"showcase content" but a baseline account setup. The user gets a familiar
structure immediately after registration and can rename, recolor or delete
it — categories are created as regular user records.

The set is the baseline every account starts from, so its names are also a
contract for the rest of the app: subscription auto-charges are filed under
«Связь и подписки» → «Подписки» (see service_subs.SUBSCRIPTION_ROOT and
SUBSCRIPTION_LEAF), therefore those two names must not change. Existing
trees are reconciled with this baseline by default_sync.

Line format: (name, icon, color, [(name, icon, color), ...]).
Icon names are strings understood by the frontend (CategoryIcon).
"""

from typing import List
from typing import Tuple

#: Subcategory is described by three fields: name, icon, color.
Subcategory = Tuple[str, str, str]
#: Category: name, icon, color and list of subcategories.
CategorySpec = Tuple[str, str, str, List[Subcategory]]

EXPENSE_CATEGORIES: List[CategorySpec] = [
    (
        "Еда и напитки",
        "utensils",
        "#e0913c",
        [
            ("Продукты", "shopping-cart", "#3aa76d"),
            ("Бар, кафе", "wine", "#e06fa0"),
            ("Ресторан, фаст-фуд", "utensils", "#c9a227"),
        ],
    ),
    (
        "Покупки",
        "shopping-bag",
        "#3aa76d",
        [
            ("Аптека, химия", "pill", "#e06fa0"),
            ("Досуг", "smile", "#8b6fd6"),
            ("Канцелярия, инструменты", "pencil", "#5b8fd6"),
            ("Подарки, радости", "gift", "#d94b4b"),
            ("Электроника, аксессуары", "laptop", "#2ba7d6"),
            ("Игры", "gamepad-2", "#8b6fd6"),
            ("Домашние животные", "paw-print", "#c9a227"),
            ("Дом, сад", "house", "#3aa76d"),
            ("Дети", "baby", "#e06fa0"),
            ("Здоровье, красота", "heart", "#e06fa0"),
            ("Украшения, аксессуары", "gem", "#c9a227"),
            ("Одежда и обувь", "shirt", "#2ba7d6"),
        ],
    ),
    (
        "Жильё",
        "house",
        "#d94b4b",
        [
            ("Страхование имущества", "shield", "#d94b4b"),
            ("Обслуживание, ремонт", "hammer", "#e0913c"),
            ("Сервисы", "bell", "#8b6fd6"),
            ("Энергия, коммунальные услуги", "zap", "#c9a227"),
            ("Ипотека", "house", "#d94b4b"),
            ("Аренда", "key", "#e0913c"),
        ],
    ),
    (
        "Транспорт",
        "bus",
        "#2ba7d6",
        [
            ("Командировки", "briefcase", "#607d8b"),
            ("Дальние поездки", "plane", "#5b8fd6"),
            ("Такси", "car", "#2ba7d6"),
            ("Общественный транспорт", "bus", "#3aa76d"),
        ],
    ),
    (
        "Автотранспорт",
        "car",
        "#607d8b",
        [
            ("Лизинг", "credit-card", "#5b8fd6"),
            ("Страхование автомобиля", "shield", "#607d8b"),
            ("Прокат", "key", "#e0913c"),
            ("Обслуживание транспорта", "wrench", "#607d8b"),
            ("Парковка", "square-parking", "#5b8fd6"),
            ("Топливо", "fuel", "#c9a227"),
        ],
    ),
    (
        "Жизнь и развлечения",
        "theater",
        "#8b6fd6",
        [
            ("Лотерея, азартные игры", "ticket", "#c26bd6"),
            ("Алкоголь, табак", "wine", "#d94b4b"),
            ("Благотворительность, подарки", "gift", "#e06fa0"),
            ("Отпуск, поездки, отели", "plane", "#2ba7d6"),
            ("ТВ, стриминг", "tv", "#8b6fd6"),
            ("Книги, аудио, подписки", "book", "#5b8fd6"),
            ("Образование, развитие", "graduation-cap", "#3aa76d"),
            ("Хобби", "palette", "#c26bd6"),
            ("Жизненные события", "sparkles", "#e06fa0"),
            ("Культура, спортивные мероприятия", "ticket", "#8b6fd6"),
            ("Активный спорт, фитнес", "dumbbell", "#3aa76d"),
            ("Велнесс, красота", "heart", "#e06fa0"),
            ("Медицинское обслуживание, врач", "stethoscope", "#d94b4b"),
        ],
    ),
    (
        "Связь и подписки",
        "smartphone",
        "#c26bd6",
        [
            ("Почтовые услуги", "mail", "#5b8fd6"),
            ("Программы, приложения, игры", "monitor", "#8b6fd6"),
            ("Интернет", "wifi", "#2ba7d6"),
            ("Телефония, мобильный телефон", "phone", "#c26bd6"),
            ("Подписки", "book", "#5b8fd6"),
        ],
    ),
    (
        "Финансовые расходы",
        "landmark",
        "#5b8fd6",
        [
            ("Алименты", "baby", "#e06fa0"),
            ("Сборы, комиссии", "percent", "#5b8fd6"),
            ("Консалтинг", "briefcase", "#607d8b"),
            ("Штрафы", "gavel", "#d94b4b"),
            ("Займы, проценты", "landmark", "#c9a227"),
            ("Страхование", "shield", "#5b8fd6"),
            ("Налоги", "landmark", "#3aa76d"),
        ],
    ),
    (
        "Инвестиции",
        "piggy-bank",
        "#e06fa0",
        [
            ("Коллекции", "sparkles", "#e06fa0"),
            ("Сбережения", "piggy-bank", "#3aa76d"),
            ("Финансовые инвестиции", "chart-line", "#2ba7d6"),
            ("Транспорт, движимое имущество", "car", "#607d8b"),
            ("Недвижимость", "building-2", "#8b6fd6"),
        ],
    ),
]

INCOME_CATEGORIES: List[CategorySpec] = [
    (
        "Доход",
        "arrow-down-left",
        "#2b9a6d",
        [
            ("Зарплата, счета", "briefcase", "#2b9a6d"),
            ("Фриланс", "laptop", "#2ba7d6"),
            ("Проценты, дивиденды", "percent", "#3aa76d"),
            ("Подарки", "gift", "#e06fa0"),
            ("Алименты", "baby", "#e06fa0"),
            ("Возвраты (налог, покупка)", "rotate-ccw", "#5b8fd6"),
            ("Лотерея, азартные игры", "ticket", "#c26bd6"),
            ("Чеки, купоны, талоны", "ticket", "#c9a227"),
            ("Доход от аренды", "house", "#3aa76d"),
            ("Взносы и гранты", "gift", "#8b6fd6"),
            ("Продажа", "tag", "#e0913c"),
        ],
    ),
]


def default_categories() -> List[Tuple[CategorySpec, str]]:
    """Default categories along with their type: expense or income."""
    return [
        *((spec, "expense") for spec in EXPENSE_CATEGORIES),
        *((spec, "income") for spec in INCOME_CATEGORIES),
    ]
