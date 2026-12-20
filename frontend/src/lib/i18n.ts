import type { Locale } from './prefs';

// DESIGN.md §9: in-repo RU/EN UI chrome dictionary (no i18n library).
export function pluralRu(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(Math.trunc(n));
  const m10 = abs % 10;
  const m100 = abs % 100;
  if (m10 === 1 && m100 !== 11) {
    return one;
  }
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) {
    return few;
  }
  return many;
}

export interface Dictionary {
  readonly itemsCount: (n: number) => string;
  readonly edition: string;
  readonly all: string;
  readonly free: string;
  readonly mine: string;
  readonly rubric: string;
  readonly curLabel: string;
  readonly orig: string;
  readonly budget: string;
  readonly upTo: string;
  readonly from: string;
  readonly anyBudget: string;
  readonly noPhoto: string;
  readonly reserve: string;
  readonly yours: string;
  readonly taken: string;
  readonly cancel: string;
  readonly reserving: string;
  readonly cancelling: string;
  readonly myCode: string;
  readonly haveCode: string;
  readonly day: string;
  readonly night: string;
  readonly stickerHead: string;
  readonly stickerBody: string;
  readonly copyCode: string;
  readonly copyLink: string;
  readonly tear: string;
  readonly tearLine: string;
  readonly colophon: string;
  readonly typeset: string;
  readonly approx: string;
  readonly empty: string;
  readonly emptyMine: string;
  readonly copiedCode: string;
  readonly copiedLink: string;
  readonly copyFailed: string;
  readonly rootHead: string;
  readonly rootBody: string;
  readonly notFoundHead: string;
  readonly notFoundBody: string;
  readonly loadErrorHead: string;
  readonly loadErrorBody: string;
  readonly retry: string;
  readonly loading: string;
  readonly close: string;
  readonly recHead: string;
  readonly recEnter: string;
  readonly recMine: string;
  readonly recPlaceholder: string;
  readonly recRedeem: string;
  readonly recRotate: string;
  readonly recNone: string;
  readonly recHiddenHint: string;
  readonly recRequired: string;
  readonly recInvalid: string;
  readonly recRateLimited: string;
  readonly recDone: string;
  readonly recDoneCount: (n: number) => string;
  readonly rotated: string;
  readonly alreadyReserved: string;
  readonly reservedToast: string;
  readonly cancelledToast: string;
  readonly fxUnavailable: string;
  readonly actionFailed: string;
  readonly openShop: (host: string) => string;
  readonly langToggleLabel: string;
  readonly modeToggleLabel: string;
  readonly adminPlaceholderHead: string;
  readonly adminPlaceholderBody: string;
  readonly adminLedger: string;
}

const RU: Dictionary = {
  itemsCount: (n) => `${n}\u00A0${pluralRu(n, 'позиция', 'позиции', 'позиций')}`,
  edition: 'Частное издание',
  all: 'Все',
  free: 'Свободные',
  mine: 'Мои брони',
  rubric: 'Рубрики',
  curLabel: 'Валюта',
  orig: 'Оригинал',
  budget: 'Бюджет',
  upTo: 'до',
  from: 'от',
  anyBudget: 'Любой бюджет',
  noPhoto: 'Без фото',
  reserve: 'Забронировать',
  yours: 'Ваш подарок',
  taken: 'Забронировано',
  cancel: 'Отменить бронь',
  reserving: 'Бронируем…',
  cancelling: 'Снимаем…',
  myCode: 'Мой код',
  haveCode: 'Есть код?',
  day: 'День',
  night: 'Ночь',
  stickerHead: 'Код восстановления',
  stickerBody:
    'Регистрация не нужна. Если откроете список в другом браузере — например, перейдёте из Telegram в Safari, — этот код вернёт ваши брони.',
  copyCode: 'Скопировать код',
  copyLink: 'Скопировать ссылку',
  tear: 'Оторвать',
  tearLine: 'линия отрыва',
  colophon: 'Частный список · доступ по прямой ссылке',
  typeset: 'Набрано',
  approx: 'Курсы ориентировочные',
  empty: 'В этой рубрике пока пусто.',
  emptyMine: 'У вас пока нет броней в этой подборке.',
  copiedCode: 'КОД СКОПИРОВАН',
  copiedLink: 'ССЫЛКА СКОПИРОВАНА',
  copyFailed: 'НЕ УДАЛОСЬ СКОПИРОВАТЬ — ВЫДЕЛИТЕ ВРУЧНУЮ',
  rootHead: 'Приватный вишлист',
  rootBody: 'Списки здесь открываются только по прямой ссылке от автора.',
  notFoundHead: 'Подборка не найдена',
  notFoundBody: 'Проверьте ссылку — возможно, она устарела или в адресе опечатка.',
  loadErrorHead: 'Не удалось открыть список',
  loadErrorBody: 'Попробуйте обновить страницу чуть позже.',
  retry: 'Повторить',
  loading: 'Загружаем выпуск…',
  close: 'Закрыть',
  recHead: 'Брони в другом браузере',
  recEnter: 'Ввести код',
  recMine: 'Мой код',
  recPlaceholder: 'XXXX-XXXX-XXXX-XXXX',
  recRedeem: 'Восстановить брони',
  recRotate: 'Выпустить новый код',
  recNone: 'Кода пока нет: он появится после первой брони.',
  recHiddenHint:
    'Исходный код не хранится в открытом виде. Если вы его не сохранили, можно выпустить новый — старый перестанет действовать.',
  recRequired: '☞ Введите код восстановления.',
  recInvalid: '☞ Такой код не найден. Проверьте символы и попробуйте снова.',
  recRateLimited: '☞ Слишком много попыток. Подождите немного и попробуйте снова.',
  recDone: 'БРОНИ ВОССТАНОВЛЕНЫ В ЭТОМ БРАУЗЕРЕ',
  recDoneCount: (n) =>
    `БРОНИ ВОССТАНОВЛЕНЫ · ${n}\u00A0${pluralRu(n, 'ПОЗИЦИЯ', 'ПОЗИЦИИ', 'ПОЗИЦИЙ')}`,
  rotated: 'НОВЫЙ КОД ВЫПУЩЕН · СТАРЫЙ БОЛЬШЕ НЕ ДЕЙСТВУЕТ',
  alreadyReserved: 'ЭТОТ ПОДАРОК УЖЕ КТО-ТО ЗАБРОНИРОВАЛ · СПИСОК ОБНОВЛЁН',
  reservedToast: 'БРОНЬ СОХРАНЕНА · ПОСМОТРЕТЬ В «МОИ БРОНИ»',
  cancelledToast: 'БРОНЬ ОТМЕНЕНА',
  fxUnavailable: 'КОНВЕРТАЦИЯ ВРЕМЕННО НЕДОСТУПНА',
  actionFailed: 'НЕ УДАЛОСЬ ВЫПОЛНИТЬ ДЕЙСТВИЕ · ПОПРОБУЙТЕ СНОВА',
  openShop: (host) => `Открыть ${host} в новой вкладке`,
  langToggleLabel: 'Переключить язык: русский или английский',
  modeToggleLabel: 'Переключить тему: светлая или тёмная',
  adminPlaceholderHead: 'Вишлист',
  adminPlaceholderBody: 'Раздел владельца находится в разработке и появится в следующем обновлении.',
  adminLedger: 'Конторская книга',
};

const EN: Dictionary = {
  itemsCount: (n) => `${n}\u00A0${n === 1 ? 'item' : 'items'}`,
  edition: 'Private edition',
  all: 'All',
  free: 'Available',
  mine: 'My picks',
  rubric: 'Sections',
  curLabel: 'Currency',
  orig: 'Original',
  budget: 'Budget',
  upTo: 'up to',
  from: 'from',
  anyBudget: 'Any budget',
  noPhoto: 'No photo',
  reserve: 'Reserve',
  yours: 'Your gift',
  taken: 'Reserved',
  cancel: 'Cancel reservation',
  reserving: 'Reserving…',
  cancelling: 'Cancelling…',
  myCode: 'My code',
  haveCode: 'Have a code?',
  day: 'Day',
  night: 'Night',
  stickerHead: 'Recovery code',
  stickerBody:
    'No account needed. If you open this list in another browser — say, from Telegram to Safari — this code brings your reservations back.',
  copyCode: 'Copy code',
  copyLink: 'Copy link',
  tear: 'Tear off',
  tearLine: 'tear here',
  colophon: 'Private list · direct link only',
  typeset: 'Typeset by',
  approx: 'Converted prices are approximate',
  empty: 'Nothing in this section yet.',
  emptyMine: 'You have not reserved anything in this list yet.',
  copiedCode: 'CODE COPIED',
  copiedLink: 'LINK COPIED',
  copyFailed: 'COPY FAILED — SELECT THE CODE MANUALLY',
  rootHead: 'Private wishlist',
  rootBody: 'Lists here open only via a direct link from their author.',
  notFoundHead: 'List not found',
  notFoundBody: 'Check the link — it may be outdated or mistyped.',
  loadErrorHead: 'Could not load this list',
  loadErrorBody: 'Please try reloading the page in a moment.',
  retry: 'Retry',
  loading: 'Loading edition…',
  close: 'Close',
  recHead: 'Reservations in another browser',
  recEnter: 'Enter code',
  recMine: 'My code',
  recPlaceholder: 'XXXX-XXXX-XXXX-XXXX',
  recRedeem: 'Restore reservations',
  recRotate: 'Issue a new code',
  recNone: 'No code yet: one appears after your first reservation.',
  recHiddenHint:
    'The original code is not stored in plain text. If you did not save it, you can issue a new one — the old code stops working.',
  recRequired: '☞ Enter your recovery code.',
  recInvalid: '☞ Code not found. Check the characters and try again.',
  recRateLimited: '☞ Too many attempts. Please wait a moment and try again.',
  recDone: 'RESERVATIONS RESTORED IN THIS BROWSER',
  recDoneCount: (n) => `RESERVATIONS RESTORED · ${n}\u00A0${n === 1 ? 'ITEM' : 'ITEMS'}`,
  rotated: 'NEW CODE ISSUED · OLD ONE NO LONGER WORKS',
  alreadyReserved: 'SOMEONE ALREADY RESERVED THIS GIFT · LIST REFRESHED',
  reservedToast: 'RESERVED · VIEW IN “MY PICKS”',
  cancelledToast: 'RESERVATION CANCELLED',
  fxUnavailable: 'CONVERSION TEMPORARILY UNAVAILABLE',
  actionFailed: 'ACTION FAILED · PLEASE TRY AGAIN',
  openShop: (host) => `Open ${host} in a new tab`,
  langToggleLabel: 'Switch language: Russian or English',
  modeToggleLabel: 'Switch colour mode: light or dark',
  adminPlaceholderHead: 'Wishlist',
  adminPlaceholderBody: 'The owner admin area is not available yet and arrives in the next update.',
  adminLedger: 'Ledger',
};

export const DICTIONARIES: Record<Locale, Dictionary> = {
  ru: RU,
  en: EN,
};

export function getDictionary(locale: Locale): Dictionary {
  return DICTIONARIES[locale];
}
