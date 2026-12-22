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
  readonly noticeKicker: string;
  readonly noPhoto: string;
  readonly reserve: string;
  readonly yours: string;
  readonly yoursShort: string;
  readonly taken: string;
  readonly takenShort: string;
  readonly coveredShort: string;
  readonly unavailableSibling: string;
  readonly unavailableOther: string;
  readonly optionsCount: (n: number) => string;
  readonly optionLabel: (n: number) => string;
  readonly pickOneHint: string;
  readonly cancel: string;
  readonly pickAnother: string;
  readonly switchOption: string;
  readonly switching: string;
  readonly backToPick: string;
  readonly reserving: string;
  readonly cancelling: string;
  readonly myCode: string;
  readonly haveCode: string;
  readonly day: string;
  readonly night: string;
  readonly stickerHead: string;
  readonly stickerPrompt: string;
  readonly stickerLink: string;
  readonly copyCode: string;
  readonly copyLink: string;
  readonly tear: string;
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
  readonly recDoneCount: (n: number) => string;
  readonly rotated: string;
  readonly alreadyReserved: string;
  readonly reservedToast: string;
  readonly switchedToast: string;
  readonly cancelledToast: string;
  readonly keptToast: string;
  readonly fxUnavailable: string;
  readonly actionFailed: string;
  readonly openShop: (host: string) => string;
  readonly langToggleLabel: string;
  readonly modeToggleLabel: string;
  readonly adminLedger: string;
  readonly adminTitle: string;
  readonly adminCheckingSession: string;
  readonly adminLoginHead: string;
  readonly adminLoginSub: string;
  readonly adminPasswordLabel: string;
  readonly adminPasswordPlaceholder: string;
  readonly adminSignIn: string;
  readonly adminSigningIn: string;
  readonly adminSignOut: string;
  readonly adminSignOutFailed: string;
  readonly adminSessionExpired: string;
  readonly adminSessionCheckError: string;
  readonly adminRefreshFailed: string;
  readonly adminAuthInvalid: string;
  readonly adminAuthRequired: string;
  readonly adminAuthRateLimited: string;
  readonly adminTabItems: string;
  readonly adminTabViews: string;
  readonly adminSummary: (items: number, views: number) => string;
  readonly adminViewsCount: (n: number) => string;
  readonly adminStatusActive: string;
  readonly adminStatusArchived: string;
  readonly adminStatusAll: string;
  readonly adminSearchPlaceholder: string;
  readonly adminSearchLabel: string;
  readonly adminNewItem: string;
  readonly adminEditItem: string;
  readonly adminNewView: string;
  readonly adminEditView: string;
  readonly adminArchivedBadge: string;
  readonly adminArchive: string;
  readonly adminRestore: string;
  readonly adminEdit: string;
  readonly adminDelete: string;
  readonly adminSave: string;
  readonly adminSaving: string;
  readonly adminCancel: string;
  readonly adminBackToViews: string;
  readonly adminEmptyItems: string;
  readonly adminEmptyArchived: string;
  readonly adminEmptyViews: string;
  readonly adminFxLabel: string;
  readonly adminFxEmpty: string;
  readonly adminFxMeta: (when: string, provider: string, count: number) => string;
  readonly adminFxMetaNoProvider: (when: string, count: number) => string;
  readonly adminFxRefresh: string;
  readonly adminFxRefreshing: string;
  readonly adminFxRefreshedToast: (count: number) => string;
  readonly adminFxUnavailable: string;
  readonly adminItemNameLabel: string;
  readonly adminItemDescLabel: string;
  readonly adminItemLinkLabel: string;
  readonly adminItemPriceLabel: string;
  readonly adminItemCurrencyLabel: string;
  readonly adminItemTagsLabel: string;
  readonly adminItemTagsHint: string;
  readonly adminImageSectionLabel: string;
  readonly adminImageTabUpload: string;
  readonly adminImageTabUrl: string;
  readonly adminImageDropHint: string;
  readonly adminImageDropSub: string;
  readonly adminImagePickFile: string;
  readonly adminImageUrlLabel: string;
  readonly adminImageRemove: string;
  readonly adminImageTooLarge: string;
  readonly adminImageUnsupported: string;
  readonly adminImageUploadFailedAfterSave: string;
  readonly adminItemSavedToast: string;
  readonly adminItemCreatedToast: string;
  readonly adminItemArchivedToast: string;
  readonly adminItemRestoredToast: string;
  readonly adminItemDeletedToast: string;
  readonly adminErrRequired: string;
  readonly adminErrTooLong: string;
  readonly adminErrInvalidUrl: string;
  readonly adminErrInvalidPrice: string;
  readonly adminErrInvalidCurrency: string;
  readonly adminErrTooManyTags: string;
  readonly adminErrInvalidTag: string;
  readonly adminErrMinGreaterThanMax: string;
  readonly adminGuardKicker: string;
  readonly adminGuardHead: string;
  readonly adminGuardBody: (name: string) => string;
  readonly adminGuardArchive: string;
  readonly adminGuardForceDelete: string;
  readonly adminViewModeDynamic: string;
  readonly adminViewModeManual: string;
  readonly adminViewNameLabel: string;
  readonly adminViewDescLabel: string;
  readonly adminViewModeLabel: string;
  readonly adminViewModeDynamicHint: string;
  readonly adminViewModeManualHint: string;
  readonly adminViewCurrencyLabel: string;
  readonly adminViewMinPriceLabel: string;
  readonly adminViewMaxPriceLabel: string;
  readonly adminViewTagsLabel: string;
  readonly adminViewTagsHint: string;
  readonly adminViewOverridesLabel: string;
  readonly adminViewOverridesFilter: string;
  readonly adminViewPin: string;
  readonly adminViewPinned: string;
  readonly adminViewExclude: string;
  readonly adminViewExcluded: string;
  readonly adminViewOverridesEmpty: string;
  readonly adminViewShareLabel: string;
  readonly adminViewPreviewHead: string;
  readonly adminViewPreviewSaved: string;
  readonly adminViewPreviewDraft: string;
  readonly adminViewPreviewEmpty: string;
  readonly adminViewPreviewMissingFx: (codes: string) => string;
  readonly adminViewSavedToast: string;
  readonly adminViewCreatedToast: string;
  readonly adminViewDeletedToast: string;
  readonly adminViewNoFilters: string;
  readonly adminViewPinnedCount: (n: number) => string;
  readonly adminViewExcludedCount: (n: number) => string;
  readonly adminViewDeleteHead: string;
  readonly adminViewDeleteBody: (name: string) => string;
  readonly adminViewDeleteConfirm: string;
  readonly adminColNo: string;
  readonly adminColItem: string;
  readonly adminColPrice: string;
  readonly adminColUpdated: string;
  readonly adminColActions: string;
  readonly adminSignedOutToast: string;
  readonly adminNewGroup: string;
  readonly adminCreateGroupTitle: string;
  readonly adminEditGroup: string;
  readonly adminGroupTag: string;
  readonly adminGroupNameLabel: string;
  readonly adminGroupDescLabel: string;
  readonly adminGroupMembersLabel: string;
  readonly adminGroupMembersFilter: string;
  readonly adminGroupMembersEmpty: string;
  readonly adminGroupInOther: (name: string) => string;
  readonly adminGroupCoverLabel: string;
  readonly adminGroupCoverModeAuto: string;
  readonly adminGroupCoverModeItem: string;
  readonly adminGroupCoverModeCustom: string;
  readonly adminGroupCoverAutoSummary: string;
  readonly adminGroupCoverAutoHint: (name: string) => string;
  readonly adminGroupCoverAutoNoPhoto: string;
  readonly adminGroupCoverItemSummary: (name: string) => string;
  readonly adminGroupCoverItemEmpty: string;
  readonly adminGroupCoverCustomSummary: string;
  readonly adminGroupCoverChip: string;
  readonly adminGroupCoverRemove: string;
  readonly adminGroupCoverUploadFailedAfterSave: string;
  readonly adminGroupCoverClearFailedAfterSave: string;
  readonly adminGroupConflictError: string;
  readonly adminGroupDeleteHead: string;
  readonly adminGroupDeleteBody: (name: string) => string;
  readonly adminGroupDeleteConfirm: string;
  readonly adminGroupCreatedToast: string;
  readonly adminGroupSavedToast: string;
  readonly adminGroupDeletedToast: string;
  readonly adminItemGroupLabel: string;
  readonly adminGroupNone: string;
  readonly adminItemGroupEmptyHint: string;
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
  noticeKicker: 'Объявление',
  noPhoto: 'Без фото',
  reserve: 'Забронировать',
  yours: 'Ваш подарок',
  yoursShort: 'Ваш',
  taken: 'Забронировано',
  takenShort: 'Занято',
  coveredShort: 'Скрыто',
  unavailableSibling: 'Скрыто вашей бронью',
  unavailableOther: 'Недоступно',
  optionsCount: (n) => `${n}\u00A0${pluralRu(n, 'вариант', 'варианта', 'вариантов')}`,
  optionLabel: (n) => `Вариант ${n}`,
  pickOneHint: 'Любой один вариант',
  cancel: 'Отменить бронь',
  pickAnother: 'Выбрать другой вариант',
  switchOption: 'Выбрать этот вариант',
  switching: 'Меняем…',
  backToPick: '← К моему выбору',
  reserving: 'Бронируем…',
  cancelling: 'Снимаем…',
  myCode: 'Мой код',
  haveCode: 'Есть код?',
  day: 'День',
  night: 'Ночь',
  stickerHead: 'Код восстановления',
  stickerPrompt: 'Код для другого браузера',
  stickerLink: 'Ссылка',
  copyCode: 'Скопировать код',
  copyLink: 'Скопировать ссылку',
  tear: 'Оторвать',
  colophon: 'Закрытый тираж · по адресной рассылке',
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
  recRequired: 'Введите код восстановления.',
  recInvalid: 'Такой код не найден. Проверьте символы и попробуйте снова.',
  recRateLimited: 'Слишком много попыток. Подождите немного и попробуйте снова.',
  recDoneCount: (n) =>
    `БРОНИ ВОССТАНОВЛЕНЫ · ${n}\u00A0${pluralRu(n, 'ПОЗИЦИЯ', 'ПОЗИЦИИ', 'ПОЗИЦИЙ')}`,
  rotated: 'НОВЫЙ КОД ВЫПУЩЕН · СТАРЫЙ БОЛЬШЕ НЕ ДЕЙСТВУЕТ',
  alreadyReserved: 'ЭТОТ ПОДАРОК УЖЕ КТО-ТО ЗАБРОНИРОВАЛ · СПИСОК ОБНОВЛЁН',
  reservedToast: 'БРОНЬ СОХРАНЕНА · ПОСМОТРЕТЬ В «МОИ БРОНИ»',
  switchedToast: 'ВЫБОР ОБНОВЛЁН · СТАРАЯ БРОНЬ ЗАМЕНЕНА',
  cancelledToast: 'БРОНЬ ОТМЕНЕНА',
  keptToast: 'ТЕКУЩАЯ БРОНЬ СОХРАНЕНА БЕЗ ИЗМЕНЕНИЙ',
  fxUnavailable: 'КОНВЕРТАЦИЯ ВРЕМЕННО НЕДОСТУПНА',
  actionFailed: 'НЕ УДАЛОСЬ ВЫПОЛНИТЬ ДЕЙСТВИЕ · ПОПРОБУЙТЕ СНОВА',
  openShop: (host) => `Открыть ${host} в новой вкладке`,
  langToggleLabel: 'Переключить язык: русский или английский',
  modeToggleLabel: 'Переключить тему: светлая или тёмная',
  adminLedger: 'Конторская книга',
  adminTitle: 'Вишлист',
  adminCheckingSession: 'Проверяем вход…',
  adminLoginHead: 'Вход владельца',
  adminLoginSub: 'Конторская книга редактируется только владельцем.',
  adminPasswordLabel: 'Пароль владельца',
  adminPasswordPlaceholder: 'Введите пароль',
  adminSignIn: 'Войти',
  adminSigningIn: 'Входим…',
  adminSignOut: 'Выйти',
  adminSignOutFailed: 'НЕ УДАЛОСЬ ВЫЙТИ · СЕАНС ВСЁ ЕЩЁ АКТИВЕН',
  adminSessionExpired: 'Сеанс истёк — войдите снова.',
  adminSessionCheckError: 'Не удалось проверить сеанс. Проверьте соединение и попробуйте снова.',
  adminRefreshFailed: 'Не удалось обновить список подарков и подборок. Показаны прежние данные.',
  adminAuthInvalid: 'Неверный пароль.',
  adminAuthRequired: 'Введите пароль.',
  adminAuthRateLimited: 'Слишком много попыток входа. Подождите немного и попробуйте снова.',
  adminTabItems: 'Подарки',
  adminTabViews: 'Подборки',
  adminSummary: (items, views) =>
    `${items}\u00A0${pluralRu(items, 'позиция', 'позиции', 'позиций')} · ${views}\u00A0${pluralRu(views, 'подборка', 'подборки', 'подборок')}`,
  adminViewsCount: (n) => `${n}\u00A0${pluralRu(n, 'подборка', 'подборки', 'подборок')}`,
  adminStatusActive: 'Активные',
  adminStatusArchived: 'Архив',
  adminStatusAll: 'Все',
  adminSearchPlaceholder: 'Поиск по названию или описанию…',
  adminSearchLabel: 'Поиск подарков',
  adminNewItem: '+ Новый подарок',
  adminEditItem: 'Редактировать подарок',
  adminNewView: '+ Новая подборка',
  adminEditView: 'Настройка подборки',
  adminArchivedBadge: 'Архив',
  adminArchive: 'В архив',
  adminRestore: 'Вернуть',
  adminEdit: 'Править',
  adminDelete: 'Удалить',
  adminSave: 'Сохранить',
  adminSaving: 'Сохраняем…',
  adminCancel: 'Отмена',
  adminBackToViews: '← К подборкам',
  adminEmptyItems: 'Подарков по текущему фильтру пока нет.',
  adminEmptyArchived: 'Архив пуст.',
  adminEmptyViews: 'Подборок пока нет — создайте первую, чтобы получить ссылку для друзей.',
  adminFxLabel: 'Курсы валют',
  adminFxEmpty: 'Курсы ещё не загружены',
  adminFxMeta: (when, provider, count) =>
    `Обновлено ${when} · ${provider} · ${count}\u00A0${pluralRu(count, 'валюта', 'валюты', 'валют')}`,
  adminFxMetaNoProvider: (when, count) =>
    `Обновлено ${when} · ${count}\u00A0${pluralRu(count, 'валюта', 'валюты', 'валют')}`,
  adminFxRefresh: 'Обновить курсы',
  adminFxRefreshing: 'Обновляем…',
  adminFxRefreshedToast: (count) =>
    `КУРСЫ ОБНОВЛЕНЫ · ${count}\u00A0${pluralRu(count, 'ВАЛЮТА', 'ВАЛЮТЫ', 'ВАЛЮТ')}`,
  adminFxUnavailable: 'Не удалось обновить курсы валют. Прежние значения сохранены.',
  adminItemNameLabel: 'Название',
  adminItemDescLabel: 'Описание',
  adminItemLinkLabel: 'Ссылка на магазин',
  adminItemPriceLabel: 'Цена',
  adminItemCurrencyLabel: 'Валюта',
  adminItemTagsLabel: 'Теги',
  adminItemTagsHint: 'Через запятую или пробел, например: книги, дом, tech (до 20).',
  adminImageSectionLabel: 'Фотография',
  adminImageTabUpload: 'Загрузить / вставить',
  adminImageTabUrl: 'По ссылке',
  adminImageDropHint: 'Перетащите файл сюда, выберите с диска или вставьте из буфера (Ctrl+V / ⌘V)',
  adminImageDropSub: 'JPEG, PNG, WebP или GIF · до 5\u00A0МБ',
  adminImagePickFile: 'Выбрать файл',
  adminImageUrlLabel: 'URL изображения (http:// или https://)',
  adminImageRemove: 'Убрать фото',
  adminImageTooLarge: 'Файл больше 5\u00A0МБ.',
  adminImageUnsupported: 'Поддерживаются только JPEG, PNG, WebP и GIF.',
  adminImageUploadFailedAfterSave:
    'Подарок сохранён, но фото не загрузилось. Попробуйте другой файл.',
  adminItemSavedToast: 'ИЗМЕНЕНИЯ СОХРАНЕНЫ',
  adminItemCreatedToast: 'ПОДАРОК ДОБАВЛЕН',
  adminItemArchivedToast: 'ПЕРЕНЕСЕНО В АРХИВ',
  adminItemRestoredToast: 'ВОЗВРАЩЕНО ИЗ АРХИВА',
  adminItemDeletedToast: 'ПОДАРОК УДАЛЁН',
  adminErrRequired: 'Обязательное поле.',
  adminErrTooLong: 'Слишком длинное значение.',
  adminErrInvalidUrl: 'Укажите корректный адрес http:// или https://.',
  adminErrInvalidPrice: 'Введите неотрицательное число.',
  adminErrInvalidCurrency: 'Нужен трёхбуквенный код ISO (например, RUB).',
  adminErrTooManyTags: 'Не больше 20 тегов.',
  adminErrInvalidTag: 'Тег: 1–40 букв, цифр, «_» или «-».',
  adminErrMinGreaterThanMax: 'Нижняя граница не может превышать верхнюю.',
  adminGuardKicker: 'Внимание',
  adminGuardHead: 'Нельзя удалить подарок',
  adminGuardBody: (name) =>
    `Кто-то уже отметил «${name}» в одной из подборок. Чтобы не нарушить сюрприз и не сломать чужую бронь, лучше убрать позицию в архив.`,
  adminGuardArchive: 'В архив',
  adminGuardForceDelete: 'Удалить всё равно',
  adminViewModeDynamic: 'Динамическая',
  adminViewModeManual: 'Ручная',
  adminViewNameLabel: 'Название подборки',
  adminViewDescLabel: 'Описание (показывается под заголовком)',
  adminViewModeLabel: 'Режим отбора',
  adminViewModeDynamicHint:
    'Подтягивает новые подходящие активные подарки автоматически (теги объединяются через «ИЛИ»).',
  adminViewModeManualHint:
    'Показывает только явно отмеченные ниже активные подарки. Новые позиции сюда сами не попадают.',
  adminViewCurrencyLabel: 'Валюта бюджета',
  adminViewMinPriceLabel: 'Цена от',
  adminViewMaxPriceLabel: 'Цена до',
  adminViewTagsLabel: 'Теги фильтра (ИЛИ)',
  adminViewTagsHint: 'Оставьте пустым, чтобы учитывать все теги.',
  adminViewOverridesLabel: 'Ручные исключения и закрепления',
  adminViewOverridesFilter: 'Найти подарок в списке…',
  adminViewPin: 'Закрепить',
  adminViewPinned: 'Закреплён',
  adminViewExclude: 'Исключить',
  adminViewExcluded: 'Исключён',
  adminViewOverridesEmpty: 'Активных подарков пока нет.',
  adminViewShareLabel: 'Ссылка для друзей',
  adminViewPreviewHead: 'Предпросмотр',
  adminViewPreviewSaved: 'Сохранено на сервере',
  adminViewPreviewDraft: 'Черновик · не сохранено',
  adminViewPreviewEmpty: 'По текущим правилам активных подарков не нашлось.',
  adminViewPreviewMissingFx: (codes) =>
    `Нет курсов для пересчёта: ${codes}. Проверьте обновление курсов.`,
  adminViewSavedToast: 'ПОДБОРКА СОХРАНЕНА',
  adminViewCreatedToast: 'ПОДБОРКА СОЗДАНА',
  adminViewDeletedToast: 'ПОДБОРКА УДАЛЕНА',
  adminViewNoFilters: 'Весь активный список',
  adminViewPinnedCount: (n) => `+${n}\u00A0закр.`,
  adminViewExcludedCount: (n) => `−${n}\u00A0искл.`,
  adminViewDeleteHead: 'Удалить подборку?',
  adminViewDeleteBody: (name) =>
    `Ссылка на подборку «${name}» перестанет открываться. Сами подарки останутся в общем списке.`,
  adminViewDeleteConfirm: 'Удалить подборку',
  adminColNo: '№',
  adminColItem: 'Подарок',
  adminColPrice: 'Цена',
  adminColUpdated: 'Обновлён',
  adminColActions: 'Действия',
  adminSignedOutToast: 'ВЫ ВЫШЛИ ИЗ СИСТЕМЫ',
  adminNewGroup: '+ Новая группа',
  adminCreateGroupTitle: 'Новая группа выбора',
  adminEditGroup: 'Настроить группу',
  adminGroupTag: 'Группа выбора',
  adminGroupNameLabel: 'Название группы',
  adminGroupDescLabel: 'Общее примечание для друзей',
  adminGroupMembersLabel: 'Подарки в группе',
  adminGroupMembersFilter: 'Найти подарок…',
  adminGroupMembersEmpty: 'Подарков пока нет.',
  adminGroupInOther: (name) => `В группе: «${name}»`,
  adminGroupCoverLabel: 'Обложка (для одиночной карточки)',
  adminGroupCoverModeAuto: 'Авто (последний)',
  adminGroupCoverModeItem: 'Из вариантов',
  adminGroupCoverModeCustom: 'Загрузить / URL',
  adminGroupCoverAutoSummary: 'Обложка: авто (последний созданный)',
  adminGroupCoverAutoHint: (name) => `Автоматически используется последнее созданное фото: «${name}».`,
  adminGroupCoverAutoNoPhoto:
    'У выбранных вариантов пока нет фото — на витрине отобразится текстовая карточка.',
  adminGroupCoverItemSummary: (name) => `Обложка: ${name}`,
  adminGroupCoverItemEmpty: 'Добавьте хотя бы один подарок в группу, чтобы выбрать обложку.',
  adminGroupCoverCustomSummary: 'Обложка: своё фото',
  adminGroupCoverChip: 'Обложка',
  adminGroupCoverRemove: 'Убрать обложку',
  adminGroupCoverUploadFailedAfterSave:
    'Группа сохранена, но обложка не загрузилась. Попробуйте другой файл.',
  adminGroupCoverClearFailedAfterSave:
    'Группа сохранена, но не удалось удалить обложку. Попробуйте ещё раз.',
  adminGroupConflictError:
    'Нельзя объединить эти подарки в одну группу: среди них уже забронировано больше одного. Инвариант «не более одного подарка из группы» защищает вас от дублей.',
  adminGroupDeleteHead: 'Удалить группу?',
  adminGroupDeleteBody: (name) =>
    `Группа «${name}» будет удалена. Входящие в неё подарки станут отдельными позициями и не будут удалены.`,
  adminGroupDeleteConfirm: 'Удалить группу',
  adminGroupCreatedToast: 'ГРУППА СОЗДАНА',
  adminGroupSavedToast: 'НАСТРОЙКИ ГРУППЫ СОХРАНЕНЫ',
  adminGroupDeletedToast: 'ГРУППА УДАЛЕНА · ПОДАРКИ СОХРАНЕНЫ',
  adminItemGroupLabel: 'Группа выбора (необязательно)',
  adminGroupNone: 'Без группы',
  adminItemGroupEmptyHint: 'Группы создаются кнопкой «+ Новая группа» в списке подарков.',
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
  noticeKicker: 'Notice',
  noPhoto: 'No photo',
  reserve: 'Reserve',
  yours: 'Your gift',
  yoursShort: 'Yours',
  taken: 'Reserved',
  takenShort: 'Taken',
  coveredShort: 'Covered',
  unavailableSibling: 'Covered by your pick',
  unavailableOther: 'Unavailable',
  optionsCount: (n) => `${n}\u00A0${n === 1 ? 'option' : 'options'}`,
  optionLabel: (n) => `Option ${n}`,
  pickOneHint: 'Pick any one',
  cancel: 'Cancel reservation',
  pickAnother: 'Pick another option',
  switchOption: 'Switch to this option',
  switching: 'Switching…',
  backToPick: '← Back to my pick',
  reserving: 'Reserving…',
  cancelling: 'Cancelling…',
  myCode: 'My code',
  haveCode: 'Have a code?',
  day: 'Day',
  night: 'Night',
  stickerHead: 'Recovery code',
  stickerPrompt: 'Code for another browser',
  stickerLink: 'Link',
  copyCode: 'Copy code',
  copyLink: 'Copy link',
  tear: 'Tear off',
  colophon: 'Private circulation · direct dispatch only',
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
  recRequired: 'Enter your recovery code.',
  recInvalid: 'Code not found. Check the characters and try again.',
  recRateLimited: 'Too many attempts. Please wait a moment and try again.',
  recDoneCount: (n) => `RESERVATIONS RESTORED · ${n}\u00A0${n === 1 ? 'ITEM' : 'ITEMS'}`,
  rotated: 'NEW CODE ISSUED · OLD ONE NO LONGER WORKS',
  alreadyReserved: 'SOMEONE ALREADY RESERVED THIS GIFT · LIST REFRESHED',
  reservedToast: 'RESERVED · VIEW IN “MY PICKS”',
  switchedToast: 'SELECTION SWAPPED ATOMICALLY',
  cancelledToast: 'RESERVATION CANCELLED',
  keptToast: 'EXISTING RESERVATION KEPT UNALTERED',
  fxUnavailable: 'CONVERSION TEMPORARILY UNAVAILABLE',
  actionFailed: 'ACTION FAILED · PLEASE TRY AGAIN',
  openShop: (host) => `Open ${host} in a new tab`,
  langToggleLabel: 'Switch language: Russian or English',
  modeToggleLabel: 'Switch colour mode: light or dark',
  adminLedger: 'Ledger',
  adminTitle: 'Wishlist',
  adminCheckingSession: 'Checking session…',
  adminLoginHead: 'Owner sign in',
  adminLoginSub: 'This ledger is private and editable by the owner only.',
  adminPasswordLabel: 'Owner password',
  adminPasswordPlaceholder: 'Enter password',
  adminSignIn: 'Sign in',
  adminSigningIn: 'Signing in…',
  adminSignOut: 'Sign out',
  adminSignOutFailed: 'SIGN-OUT FAILED · SESSION IS STILL ACTIVE',
  adminSessionExpired: 'Session expired — please sign in again.',
  adminSessionCheckError: 'Could not verify your session. Check your connection and try again.',
  adminRefreshFailed: 'Could not refresh gifts and views. Showing previously loaded data.',
  adminAuthInvalid: 'Incorrect password.',
  adminAuthRequired: 'Enter your password.',
  adminAuthRateLimited: 'Too many sign-in attempts. Please wait a moment and try again.',
  adminTabItems: 'Gifts',
  adminTabViews: 'Views',
  adminSummary: (items, views) =>
    `${items}\u00A0${items === 1 ? 'item' : 'items'} · ${views}\u00A0${views === 1 ? 'view' : 'views'}`,
  adminViewsCount: (n) => `${n}\u00A0${n === 1 ? 'view' : 'views'}`,
  adminStatusActive: 'Active',
  adminStatusArchived: 'Archived',
  adminStatusAll: 'All',
  adminSearchPlaceholder: 'Search by name or description…',
  adminSearchLabel: 'Search gifts',
  adminNewItem: '+ New gift',
  adminEditItem: 'Edit gift',
  adminNewView: '+ New view',
  adminEditView: 'Edit view',
  adminArchivedBadge: 'Archived',
  adminArchive: 'Archive',
  adminRestore: 'Restore',
  adminEdit: 'Edit',
  adminDelete: 'Delete',
  adminSave: 'Save',
  adminSaving: 'Saving…',
  adminCancel: 'Cancel',
  adminBackToViews: '← Back to views',
  adminEmptyItems: 'No gifts match the current filter.',
  adminEmptyArchived: 'Archive is empty.',
  adminEmptyViews: 'No views yet — create one to get a shareable link.',
  adminFxLabel: 'Exchange rates',
  adminFxEmpty: 'Rates not fetched yet',
  adminFxMeta: (when, provider, count) =>
    `Updated ${when} · ${provider} · ${count}\u00A0${count === 1 ? 'currency' : 'currencies'}`,
  adminFxMetaNoProvider: (when, count) =>
    `Updated ${when} · ${count}\u00A0${count === 1 ? 'currency' : 'currencies'}`,
  adminFxRefresh: 'Refresh rates',
  adminFxRefreshing: 'Refreshing…',
  adminFxRefreshedToast: (count) =>
    `RATES UPDATED · ${count}\u00A0${count === 1 ? 'CURRENCY' : 'CURRENCIES'}`,
  adminFxUnavailable: 'Could not refresh exchange rates. Existing cached rates remain in use.',
  adminItemNameLabel: 'Name',
  adminItemDescLabel: 'Description',
  adminItemLinkLabel: 'Store link',
  adminItemPriceLabel: 'Price',
  adminItemCurrencyLabel: 'Currency',
  adminItemTagsLabel: 'Tags',
  adminItemTagsHint: 'Comma or space separated, e.g. books, desk, tech (up to 20).',
  adminImageSectionLabel: 'Photo',
  adminImageTabUpload: 'Upload / Paste',
  adminImageTabUrl: 'URL',
  adminImageDropHint: 'Drop an image here, pick a file, or paste from clipboard (Ctrl+V / ⌘V)',
  adminImageDropSub: 'JPEG, PNG, WebP, or GIF · up to 5\u00A0MiB',
  adminImagePickFile: 'Choose file',
  adminImageUrlLabel: 'Image URL (http:// or https://)',
  adminImageRemove: 'Remove image',
  adminImageTooLarge: 'File exceeds 5\u00A0MiB.',
  adminImageUnsupported: 'Only JPEG, PNG, WebP, and GIF images are supported.',
  adminImageUploadFailedAfterSave:
    'Gift saved, but image upload failed. Please try another file.',
  adminItemSavedToast: 'CHANGES SAVED',
  adminItemCreatedToast: 'GIFT ADDED',
  adminItemArchivedToast: 'MOVED TO ARCHIVE',
  adminItemRestoredToast: 'RESTORED FROM ARCHIVE',
  adminItemDeletedToast: 'GIFT DELETED',
  adminErrRequired: 'Required field.',
  adminErrTooLong: 'Value is too long.',
  adminErrInvalidUrl: 'Enter a valid http:// or https:// URL.',
  adminErrInvalidPrice: 'Enter a non-negative number.',
  adminErrInvalidCurrency: 'Enter a 3-letter ISO currency code (e.g. RUB).',
  adminErrTooManyTags: 'Maximum 20 tags allowed.',
  adminErrInvalidTag: 'Tag: 1–40 letters, digits, “_”, or “-”.',
  adminErrMinGreaterThanMax: 'Minimum price cannot exceed maximum price.',
  adminGuardKicker: 'Warning',
  adminGuardHead: 'Gift cannot be deleted yet',
  adminGuardBody: (name) =>
    `Someone has reserved “${name}” in a shared view. Archive it instead to keep the surprise intact and avoid breaking their pick.`,
  adminGuardArchive: 'Archive',
  adminGuardForceDelete: 'Delete anyway',
  adminViewModeDynamic: 'Dynamic',
  adminViewModeManual: 'Manual',
  adminViewNameLabel: 'View name',
  adminViewDescLabel: 'Description (shown beneath title)',
  adminViewModeLabel: 'Selection mode',
  adminViewModeDynamicHint:
    'Automatically includes new matching active gifts (tags use OR matching).',
  adminViewModeManualHint:
    'Shows only the active gifts explicitly pinned below. New gifts are never added automatically.',
  adminViewCurrencyLabel: 'Budget currency',
  adminViewMinPriceLabel: 'Min price',
  adminViewMaxPriceLabel: 'Max price',
  adminViewTagsLabel: 'Filter tags (OR)',
  adminViewTagsHint: 'Leave empty to match all tags.',
  adminViewOverridesLabel: 'Manual pins & exclusions',
  adminViewOverridesFilter: 'Filter active gifts…',
  adminViewPin: 'Pin',
  adminViewPinned: 'Pinned',
  adminViewExclude: 'Exclude',
  adminViewExcluded: 'Excluded',
  adminViewOverridesEmpty: 'No active gifts available yet.',
  adminViewShareLabel: 'Share link',
  adminViewPreviewHead: 'Preview',
  adminViewPreviewSaved: 'Saved preview',
  adminViewPreviewDraft: 'Draft · unsaved',
  adminViewPreviewEmpty: 'No active gifts match the current rules.',
  adminViewPreviewMissingFx: (codes) =>
    `Missing FX rates for conversion: ${codes}. Try refreshing rates.`,
  adminViewSavedToast: 'VIEW SAVED',
  adminViewCreatedToast: 'VIEW CREATED',
  adminViewDeletedToast: 'VIEW DELETED',
  adminViewNoFilters: 'All active gifts',
  adminViewPinnedCount: (n) => `+${n}\u00A0pinned`,
  adminViewExcludedCount: (n) => `−${n}\u00A0excl.`,
  adminViewDeleteHead: 'Delete this view?',
  adminViewDeleteBody: (name) =>
    `The share link for “${name}” will stop working. The gifts themselves remain in your ledger.`,
  adminViewDeleteConfirm: 'Delete view',
  adminColNo: '№',
  adminColItem: 'Gift',
  adminColPrice: 'Price',
  adminColUpdated: 'Updated',
  adminColActions: 'Actions',
  adminSignedOutToast: 'SIGNED OUT',
  adminNewGroup: '+ New group',
  adminCreateGroupTitle: 'New choice group',
  adminEditGroup: 'Edit group',
  adminGroupTag: 'Choice group',
  adminGroupNameLabel: 'Group title',
  adminGroupDescLabel: 'Shared note for friends',
  adminGroupMembersLabel: 'Gifts in this group',
  adminGroupMembersFilter: 'Filter gifts…',
  adminGroupMembersEmpty: 'No gifts available yet.',
  adminGroupInOther: (name) => `In: “${name}”`,
  adminGroupCoverLabel: 'Cover image (single-cover mode)',
  adminGroupCoverModeAuto: 'Auto (last created)',
  adminGroupCoverModeItem: 'Pick from options',
  adminGroupCoverModeCustom: 'Upload / URL',
  adminGroupCoverAutoSummary: 'Cover: auto (last created)',
  adminGroupCoverAutoHint: (name) => `Automatically uses the last created item’s photo: “${name}”.`,
  adminGroupCoverAutoNoPhoto:
    'None of the selected options have a photo yet — a typographic card will be shown.',
  adminGroupCoverItemSummary: (name) => `Cover: ${name}`,
  adminGroupCoverItemEmpty: 'Add at least one gift to this group to pick a cover option.',
  adminGroupCoverCustomSummary: 'Cover: custom image',
  adminGroupCoverChip: 'Cover',
  adminGroupCoverRemove: 'Remove cover',
  adminGroupCoverUploadFailedAfterSave:
    'Group saved, but cover upload failed. Please try another file.',
  adminGroupCoverClearFailedAfterSave:
    'Group saved, but removing the cover failed. Please try again.',
  adminGroupConflictError:
    'Cannot combine these items into one group because more than one is already reserved. The at-most-one invariant prevents duplicate gifts.',
  adminGroupDeleteHead: 'Delete this group?',
  adminGroupDeleteBody: (name) =>
    `The group “${name}” will be removed. Its member gifts will be ungrouped and will NOT be deleted.`,
  adminGroupDeleteConfirm: 'Delete group',
  adminGroupCreatedToast: 'GROUP CREATED',
  adminGroupSavedToast: 'GROUP SETTINGS SAVED',
  adminGroupDeletedToast: 'GROUP DELETED · GIFTS KEPT',
  adminItemGroupLabel: 'Choice group (optional)',
  adminGroupNone: 'None',
  adminItemGroupEmptyHint: 'Create a group using “+ New group” in the gifts ledger.',
};

export const DICTIONARIES: Record<Locale, Dictionary> = {
  ru: RU,
  en: EN,
};

export function getDictionary(locale: Locale): Dictionary {
  return DICTIONARIES[locale];
}
