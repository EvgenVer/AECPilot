// Каталог строк главного процесса: то, что видит человек (задача T27, часть 2).
//
// Два дерева с одним набором ключей — `ru` (источник правды: тексты дословно те,
// что были в коде до каталога) и `en`. Тип `en` выведен из `ru`, поэтому ключ или
// число параметров, пропущенные в английском, не соберутся; `i18n-catalog.test.ts`
// дополнительно сверяет подстановки и то, что английский не остался русским.
//
// Сюда НЕ идут: строки журнала, сообщения разработчику и всё, что читает модель
// (промпты, SOUL, примечания инструментов) — см. шапку `i18n.ts`.
// Строка с подстановкой — функция: порядок слов в двух языках разный.

const ru = {
  // --- Общие ответы окну ----------------------------------------------------
  'common.noProject': 'Нет открытого проекта',
  'common.noProjectLc': 'нет открытого проекта',
  'common.sourceNotFound': 'Источник не найден',
  'common.fileNotFound': 'Файл не найден',
  'common.fileNoAccess': 'Нет доступа к файлу',
  // Задача T98: служба задач проекта.
  'tasks.untitled': 'Без названия',
  'tasks.newTask': 'Новая задача',
  'tasks.status.todo': 'К работе',
  'tasks.status.inProgress': 'В работе',
  'tasks.status.blocked': 'Заблокировано',
  'tasks.status.review': 'На проверку',
  'tasks.status.done': 'Готово',
  'tasks.status.cancelled': 'Отменено',
  'tasks.notReady': 'Задачи проекта ещё не загружены',
  // Задача T104: холсты.
  'canvas.badName':
    'Имя холста: буквы, цифры, пробел и знаки _ . ( ) -, до 120 знаков, без косой черты',
  // Задача T106: инструменты агента для холстов.
  'canvas.agent.noCanvas': (name: string) => `Нет холста «${name}»`,
  'canvas.agent.noShapes': 'Нечего рисовать: дайте фигуры (shapes) или Mermaid (mermaid)',
  'canvas.agent.tooMany': (max: number) => `Слишком много фигур за раз: не больше ${max}`,
  'canvas.agent.badShape': (index: number, type: string) =>
    `Фигура ${index}: тип «${type}» не поддерживается (rectangle, ellipse, diamond, arrow, line, text)`,
  'canvas.agent.noObjects': 'На холсте нет таких объектов',
  'canvas.agent.tooLong': (max: number) => `Схема Mermaid слишком длинная: не больше ${max} знаков`,
  'canvas.agent.idTaken':
    'id фигуры уже занят объектом холста: дайте другие id или не задавайте их',
  'canvas.agent.confirmCards': (count: number, name: string) =>
    `Агент хочет убрать с холста «${name}» карточки задач (${count}). Принять?`,
  'canvas.send.prompt': (name: string, question: string, objects: string) =>
    `${question || 'Посмотри на эти объекты холста.'}\n\n` +
    `Выделенное на холсте «${name}» (объекты с id; холст доступен тебе инструментами canvas_read и canvas_draw):\n${objects}`,
  'canvas.send.nothing': 'Ничего не выделено',
  'tasks.undo.canvas': 'Холст «%s»',
  // Задача T103: исполнитель «агент».
  'tasks.agentRun.prompt': (title: string, id: string, due: string, body: string, files: string) =>
    `Тебе назначена задача проекта «${title}» (id ${id}${due ? `, срок ${due}` : ''}).\n\n` +
    `${body || '(описания нет)'}\n\nВложения задачи:\n${files}\n\n` +
    'Сделай задачу. Задачи проекта доступны тебе инструментами aec-workbench (task_get и другие). ' +
    'Последним сообщением дай итог для человека: что сделано и что проверить. ' +
    'Программа запишет его комментарием в карточку и поставит задачу «На проверку».',
  'tasks.agentRun.noFiles': 'нет',
  'tasks.agentRun.failed': (reason: string, text: string) =>
    `Агент не закончил задачу (${reason})${text ? `: ${text}` : ''}`,
  'tasks.agentRun.interrupted': 'ход остановлен',
  'tasks.agentRun.tooLong': 'ход идёт дольше шести часов; что агент сделает дальше — в чате задачи',
  'tasks.agentRun.lostLink':
    'связь с ядром прерывалась, конец хода сюда не дошёл; итог — в чате задачи',
  'tasks.agentRun.error': 'ошибка',
  'tasks.agentRun.notStarted': (error: string) =>
    `Агент не смог взяться за задачу: ${error === 'no gateway' ? 'нет связи с ядром' : error}`,
  // Задача T102: раскладка плана.
  'tasks.plan.error.unknownTasks': (ids: string) => `Таких задач нет: ${ids}`,
  'tasks.plan.error.noTasks': 'Раскладывать нечего: открытых задач нет',
  'tasks.plan.error.unknownPerson': (id: string) => `Такого человека в списке проекта нет: ${id}`,
  'tasks.plan.error.pinOutside': (id: string) =>
    `Задача закреплена за человеком, которого нет в раскладке: ${id}`,
  'tasks.plan.error.badStart': (value: string) => `Дата начала не прочитана: ${value}`,
  'tasks.plan.gone': 'Этого черновика плана уже нет: его применили, отклонили или посчитали заново',
  'tasks.plan.badDates': 'Даты задачи не прочитаны: нужен вид ГГГГ-ММ-ДД, срок не раньше начала',
  'tasks.plan.agentNote':
    'Это черновик на диаграмме Ганта; даты карточек не изменены. Человек применяет его кнопкой «Применить» в окне Ганта или отклоняет.',
  // Задача T99: инструменты агента для задач и вопросы человеку.
  'tasks.agent.noProject':
    'Проект не открыт, его задачи здесь недоступны (режим «сервер + ноутбук») или запрос начат в другом проекте',
  'tasks.agent.noTask': (id: string) => `Нет задачи ${id}`,
  'tasks.agent.declined': 'Человек отказал — ничего не изменено',
  'tasks.agent.confirmMany': (count: number) =>
    `Агент хочет изменить сразу несколько задач (${count}). Принять?`,
  'tasks.agent.confirmDelete': (title: string) => `Агент хочет удалить задачу «${title}». Принять?`,
  'tasks.agent.confirmDates': (count: number) =>
    `Агент в этом запросе переносит сроки у нескольких задач (${count}). Принять?`,
  'tasks.agent.confirmDeleteDetail':
    'Файл задачи будет удалён, подзадачи станут задачами верхнего уровня. Удаление можно вернуть отменой правок агента за этот запрос.',
  'tasks.agent.confirmUndoConflict': (count: number) =>
    `После агента эти задачи меняли (${count}). Отменить правки агента и в них, затерев более поздние изменения?`,
  'tasks.agent.nothingToUndo': 'В этом запросе агент ничего не менял в задачах и холстах',
  'tasks.agent.author': 'Агент',
  'tasks.agent.dialogTitle': 'Задачи проекта',
  'tasks.agent.allow': 'Принять',
  'tasks.agent.confirmUndo': (tasks: number, deletes: number) =>
    `Отменить правки агента в задачах (${tasks})? Созданные им задачи будут удалены (${deletes}).`,
  'tasks.agent.confirmPeople': (count: number) =>
    `Агент хочет убрать людей из списка исполнителей (${count}). Принять?`,
  'tasks.agent.deny': 'Отклонить',
  'tasks.undo.people': 'Список исполнителей',
  'tasks.undo.board': 'Колонки доски',
  // Задача T100: окна доски, Ганта и холстов.
  'workbench.window.board': 'Задачи проекта — доска',
  'workbench.window.gantt': 'Задачи проекта — диаграмма Ганта',
  'workbench.window.canvas': (name: string) => `Холст — ${name}`,
  'workbench.window.badRequest': 'Неизвестное окно задач',
  'workbench.window.unavailable':
    'Задачи и холсты работают с файлами проекта на этом компьютере. В режиме «сервер + ноутбук» файлы проекта на сервере, поэтому доска, Гант и холсты здесь выключены.',
  'common.notAFile': 'Это не файл',
  'common.notAFileDot': 'Это не файл.',
  'common.folderNotDocument': 'Это папка, а не документ',
  'common.fileTooLargeToView': 'Файл слишком велик для просмотра',
  'common.indexingAlreadyRunning': 'Индексация уже идёт',
  'common.noGatewayLc': 'нет связи со шлюзом',
  'common.noCoreConnectionLc': 'нет связи с ядром',
  'common.coreStillStarting':
    'Ядро всё ещё запускается — повторите через минуту. Если не поможет, перезапустите приложение',
  'plugins.updateAllRefused':
    'В AECPilot плагины не обновляются все разом: каждое обновление проходит проверку доверия. Обновите нужный плагин в его карточке',
  'licenses.noticesMissing':
    'Файла лицензий нет: он собирается вместе с установщиком и лежит в папке установленной программы',

  // --- Диалоги и меню --------------------------------------------------------
  'tray.show': 'Показать AECPilot',
  'tray.quit': 'Выйти из AECPilot',
  'tray.startAtLogin': 'Запускать вместе с Windows',
  'remoteProject.noFolder': 'такой папки на сервере нет или она не читается',
  'remoteProject.folderRejected': (reason: string) =>
    `Сервер не принял папку как рабочую: ${reason}`,
  'remoteProject.serverDidNotOpen':
    'Сервер не подтвердил открытие проекта за две минуты. Проверьте, что сервер AECPilot запущен (значок в трее на сервере), и попробуйте снова.',
  'remoteProject.scanOnServer':
    'Сканирует сервер по своему расписанию — в том числе при закрытом приложении.',
  'remoteProject.requestFailed': (reason: string) =>
    `Не удалось передать просьбу серверу: ${reason}`,
  'remoteProject.serverDidNotAnswer':
    'Сервер не ответил на просьбу за полторы минуты. Проверьте, что сервер AECPilot запущен, и попробуйте снова.',
  'remoteProject.wholeIndexOnly':
    'На сервере индексируется весь проект целиком: выборочная индексация и перестройка — только на самом сервере.',
  'connection.clientHasNoCore':
    'Это установка «только приложение»: своего ядра здесь нет. Подключитесь к серверу.',
  'serverTray.tooltip': 'AECPilot — сервер',
  'serverTray.running': 'Сервер AECPilot работает',
  'serverTray.starting': 'Сервер AECPilot запускается…',
  'serverTray.failed': 'Сервер AECPilot не запустился — см. журнал',
  'serverTray.copyAddress': 'Скопировать адрес для подключения',
  'serverTray.cancel': 'Отмена',
  'serverTray.copied': (address: string) =>
    `Скопировано: ${address}. На ноутбуке: «Настройки» → «Шлюзы» → SSH.`,
  'serverTray.quit': 'Остановить сервер',
  'serverTray.keys': 'Ключи моделей…',
  'serverKeys.title': 'AECPilot — ключи моделей',
  'serverKeys.intro':
    'Ключи провайдеров для ядра и индексации на этом сервере. Хранятся зашифрованными здесь же и по сети не передаются; сохранённое значение окно не показывает.',
  'serverKeys.stored': 'сохранён',
  'serverKeys.notStored': 'не задан',
  'serverKeys.envWins': 'задан в .env профиля — значение оттуда сильнее',
  'serverKeys.name': 'Переменная',
  'serverKeys.value': 'Ключ',
  'serverKeys.save': 'Сохранить',
  'serverKeys.remove': 'Удалить',
  'serverKeys.close': 'Закрыть',
  'serverKeys.saving': 'Сохраняю и перезапускаю ядро…',
  'serverKeys.saved': 'Ключ сохранён, ядро перезапущено.',
  'serverKeys.removed': 'Ключ удалён, ядро перезапущено.',
  'serverKeys.restartFailed': (reason: string) =>
    `Ключ сохранён, но ядро не перезапустилось: ${reason}`,
  'serverKeys.badName':
    'Имя переменной — заглавные латинские буквы, цифры и «_», например GEMINI_API_KEY; системные переменные (PATH, PYTHON…, NODE_… и подобные) ключом быть не могут.',
  'serverKeys.emptyKey': 'Введите ключ.',
  'serverKeys.badKey': 'Ключ — одна строка без управляющих символов, не длиннее 8192 знаков.',
  'serverKeys.noEncryption':
    'Шифрование на этой машине недоступно — ключ не сохранён (в открытом виде не пишем).',
  'crash.message': 'Окно AECPilot остановилось',
  'crash.detail':
    'Перезагрузка не помогла или невозможна. Сохранённые чаты на месте. Загрузите окно ещё раз или закройте его; что произошло, видно в журнале.',
  'crash.reload': 'Загрузить ещё раз',
  'crash.close': 'Закрыть окно',
  'quit.buttonQuit': 'Выйти',
  'quit.buttonStay': 'Остаться',
  'quit.andMore': (remaining: number) => `• и ещё ${remaining}`,
  'quit.oneChat': 'Агент ещё работает в одном чате.',
  'quit.manyChats': (count: number) => `Агент ещё работает в чатах: ${count}.`,
  'quit.detail': 'Выход остановит его посреди хода. Всё, что он не успел дописать, пропадёт.',
  'attach.empty': 'пустой файл',
  'attach.tooLarge': 'файл слишком велик',
  'attach.readForbidden':
    'файл вне проекта и его папок источников — читать можно файлы проекта, вложения и выбранные вами файлы',
  'preview.navMessageHost': (host: string) => `Страница уводит на ${host}`,
  'preview.navMessageOther': 'Страница уводит на другой адрес',
  'preview.navDetail': (address: string) =>
    `Открытая страница пытается перейти по адресу:\n${address}\n\n` +
    'Это другой сайт, а не другая страница того же сайта. Вместе с адресом ' +
    'туда уходит всё, что в нём написано, — поэтому решение за вами.',
  'preview.navGo': 'Перейти',
  'preview.navStay': 'Остаться',

  // --- Чат и окна ------------------------------------------------------------
  // Задача T132 (UR73): карточка «Выполнить на вашем компьютере?».
  'device.sourcesUnknown':
    'Список папок-источников сейчас прочитать не удалось — проверьте, не затрагивает ли действие одну из них.',
  'device.source': (path: string) =>
    `Действие затрагивает папку-источник «${path}» — источники только для чтения.`,
  'device.command': (text: string) => `Выполнить команду: ${text}`,
  'device.background': (text: string) => `Запустить команду в фоне: ${text}`,
  'device.folder': (path: string) => `Папка: ${path}.`,
  'device.read': (path: string) => `Прочитать файл: ${path}`,
  'device.write': (path: string) => `Записать файл: ${path}`,
  'device.edit': (path: string) => `Изменить файлы: ${path}`,
  'device.search': (path: string) => `Искать в файлах: ${path}`,
  'device.screen': 'Управлять экраном, мышью и клавиатурой',
  'device.poll': 'Узнать, чем занята команда, запущенная в фоне',
  'device.other': (tool: string) => `Действие инструмента «${tool}»`,
  'chat.emptyMessage': 'пустое сообщение',
  'chat.unknownTarget': 'неизвестная цель отправки',
  'chat.windowShotGone': 'Снимок окна устарел. Уберите его или сделайте новый.',
  'chat.projectNotOpen': 'проект не открыт',
  'window.sessionMissing': 'номер сессии не указан',
  'window.sessionBroken': 'номер сессии испорчен',
  'window.tabMissing': 'номер вкладки не указан',
  'window.tabBroken': 'номер вкладки испорчен',

  // --- Предпросмотр, файлы, сохранение --------------------------------------
  'preview.fileGone': 'Файла нет на диске — возможно, он был удалён или переименован',
  'preview.readFailed': (message: string) => `Не удалось прочитать файл: ${message}`,
  'preview.remoteNoWatch': 'Файлы на машине ядра — следить за ними отсюда нечем',
  'preview.watchFailed': (message: string) => `Не удалось начать слежение: ${message}`,
  'preview.nothingToSave': 'Нечего сохранять',
  'preview.saveFailed': (message: string) => `Не удалось сохранить: ${message}`,
  'preview.remoteCannotOpen': 'Файл лежит на машине ядра — открыть его здесь нечем',
  'preview.guestNotFound': 'Гость предпросмотра не найден',
  'preview.captureFailed': (message: string) => `Не удалось снять предпросмотр: ${message}`,
  'preview.captureEmpty': 'Снимок предпросмотра пуст',
  'preview.externalOnly':
    'В браузере открывается только страница проекта, выбранный вами файл или то, что предпросмотр сам выгрузил',
  'preview.watchOutside': 'Файл вне проекта и его папок источников — программа его не откроет',
  'preview.writeOutside': 'Сохранять можно только в файл внутри проекта или выбранный в диалоге',
  'reveal.outside':
    'Показать в папке можно только файл внутри проекта или в подключённой папке источников',
  'document.outside': 'Файл вне проекта и его папок источников — программа его не откроет',
  'report.exportOutside':
    'Отчёт выгружается рядом с исходным файлом, поэтому исходный файл должен лежать в папке проекта. Папки источников программа не меняет',
  'artifact.pathMissing': 'путь не указан',
  'artifact.isLink': 'это ссылка, а не файл',
  'artifact.controlChars': 'путь содержит управляющие символы',
  'artifact.relativeNoProject': 'путь относительный, а проект не открыт',
  'link.missing': 'ссылка не указана',
  'link.tooLong': 'ссылка слишком длинная',
  'link.notUrl': 'ссылка не разобрана как URL',
  'link.schemeForbidden': (protocol: string) => `схема ${protocol} не разрешена`,
  'files.liveOnCoreMachine':
    'Ядро работает на другой машине — у этого файла нет пути на вашем компьютере.',
  'files.notFoundOnCore': 'Файл не найден на машине ядра',
  'files.readFailedOnCore': (text: string) => `Не удалось прочитать файл на машине ядра: ${text}`,
  'files.badFileAnswer': 'Ядро вернуло файл в непонятном виде',
  'saveOut.remoteRefused':
    'Эта картинка лежит в интернете. Откройте её ссылку в браузере и сохраните ' +
    'оттуда — приложение не скачивает файлы по сети вместо окна.',
  'saveOut.noAddress': 'Адрес картинки не указан.',
  'saveOut.controlChars': 'Адрес содержит управляющие символы.',
  'saveOut.brokenDataUrl': 'Картинку не удалось прочитать: адрес data: испорчен.',
  'saveOut.saveTextTitle': 'Сохранить',
  'saveOut.schemeRefused': (scheme: string) => `Приложение не сохраняет адреса вида «${scheme}:».`,
  'saveOut.outsideProject':
    'Сохранять можно только файлы внутри рабочей папки проекта. Этот файл лежит ' +
    'за её пределами — откройте его в проводнике.',
  'saveOut.writeFailed': (message: string) => `Не удалось записать файл: ${message}`,
  'saveOut.fileGone': 'Файла нет на диске — возможно, он был удалён или переименован.',
  'saveOut.backupRefused': 'Это не файл резервной копии агента — сохранять его нельзя.',
  'saveOut.imageEmpty': 'Картинка пустая — сохранять нечего.',
  'saveOut.downloadFailed': (why: string) => `Не удалось скачать картинку: ${why}`,
  'saveOut.notAnImage': 'По этому адресу лежит не картинка — сохранять её нельзя.',
  'saveOut.imageTooLarge': 'Картинка больше 25 МБ — сохраните её через браузер.',
  'sheet.noSheets': 'В книге нет листов',
  'sheet.fileTooBig': 'Книга больше 50 МБ — откройте её в Excel',
  'sheet.unpackedTooBig': 'Книга распаковывается больше чем в 400 МБ — откройте её в Excel',
  'trash.failed': (message: string) => `Не удалось переместить в корзину: ${message}`,

  // --- Пути внутри проекта и источника ---------------------------------------
  'path.controlChars': 'Путь содержит недопустимые управляющие символы',
  'path.devicePrefix': 'Служебные префиксы путей (\\\\?\\, \\\\.\\) не поддерживаются',
  'path.colon': 'Путь не может содержать «:»',
  'path.empty': 'Путь не может быть пустым',
  'vault.relativeInside': 'Путь должен быть относительным путём внутри проекта',
  'vault.cannotLeave': 'Путь не может выходить за пределы проекта',
  'vault.leaves': 'Путь выходит за пределы проекта',
  'vault.symlink': 'Путь ведёт за пределы проекта через симлинк',
  'vault.serviceFolder': 'Доступ к служебной папке .aecpilot запрещён',
  'vault.projectChanged':
    'Проект, из которого открыт файл, в этом запуске не открывался — правка не записана',
  'vault.rootOperation': 'Операция над самой папкой проекта недопустима',
  'vault.isProjectFolder': 'Это папка проекта, а не документ',
  'vault.nameEmpty': 'Имя не может быть пустым',
  'vault.nameForbiddenChars': 'Имя содержит запрещённые символы: < > : " / \\ | ? *',
  'vault.nameInvalid': 'Недопустимое имя',
  'vault.nameEndsDotOrSpace': 'Имя не может заканчиваться точкой или пробелом',
  'vault.nameReserved':
    'Это имя зарезервировано системой Windows (CON, PRN, AUX, NUL, COM1-9, LPT1-9)',
  'vault.nameExists': 'Файл или папка с таким именем уже существует',
  'source.relativeInside': 'Путь должен быть относительным путём внутри источника',
  'source.cannotLeave': 'Путь не может выходить за пределы источника',
  'source.leaves': 'Путь выходит за пределы источника',
  'source.symlink': 'Путь ведёт за пределы источника через симлинк',
  'source.isSourceFolder': 'Это папка источника, а не документ',
  'source.notConnected': (id: string) => `Источник «${id}» не подключён`,

  // --- Проект ---------------------------------------------------------------
  'project.agentsExists':
    'В папке уже есть свой файл AGENTS.md — он останется без изменений, будет добавлена только недостающая структура vault',
  'project.aecpilotForeign':
    'В папке уже есть папка или файл «.aecpilot», не относящиеся к этому проекту — они останутся без изменений',
  'project.pathIsFile': 'Указанный путь — файл, а не папка',
  'project.aecpilotIsFile':
    '«.aecpilot» занят файлом — переместите или переименуйте его, чтобы продолжить',
  'project.createFailed': (message: string) => `Не удалось создать проект: ${message}`,
  'project.nameEmpty': 'название проекта не может быть пустым',
  'project.pickInDialog': 'папку проекта нужно выбрать в диалоге выбора папки',
  'project.forgetOpen': 'открытый проект нельзя убрать из списка — сначала откройте другой',
  'remoteProject.renameOnServer':
    'проект лежит на сервере — переименуйте его на той машине, где работает сервер',
  'project.templateReadFailed': (message: string) =>
    `не удалось прочитать шаблон AGENTS.md: ${message}`,
  'project.alreadyProject':
    'Эта папка уже является проектом AECPilot — откройте её через «Открыть проект»',
  'project.folderNotFound': 'Папка не найдена',
  'project.folderUnavailable': (message: string) => `Папка недоступна: ${message}`,
  'project.jsonBroken': 'Файл .aecpilot/project.json повреждён (невалидный JSON)',
  'project.jsonInvalid': (details: string) => `Некорректный project.json: ${details}`,
  'project.wikiLanguageEmpty': 'Язык вики не может быть пустым',
  'project.scanIntervalPositive': 'Интервал сканирования должен быть больше нуля',
  'project.extractionLanguageTrim': 'Язык извлечения не должен начинаться или кончаться пробелом',
  'project.jsonWriteFailed': 'не удалось записать project.json',
  'project.sourcePathUnavailable':
    'Путь сейчас недоступен — источник будет добавлен как недоступный',
  'project.jsonInvalidAfterAdd': (details: string) =>
    `Некорректный project.json после добавления: ${details}`,
  'project.jsonSaveFailed': (message: string) => `Не удалось сохранить project.json: ${message}`,

  // --- Индекс и граф --------------------------------------------------------
  'index.pickFileOrFolder': 'Выберите файл или папку',
  'index.waitIndexing': 'Идёт индексация — дождитесь её конца',
  'index.waitGraph': 'Строится граф — дождитесь его конца',
  'index.folderRemoved': (name: string) => `Папка «${name}» убрана из индекса — верните её целиком`,
  'index.pickProjectFileOrFolder': 'Выберите файл или папку проекта',
  'index.graphBuildingEnableAfter': 'Строится граф — включите после него',
  'index.indexingRemoveAfter': 'Идёт индексация — уберите после неё',
  'index.graphBuildingRemoveAfter': 'Строится граф — уберите после него',
  'index.graphAlreadyBuilding': 'Граф уже строится',
  'index.graphAfterIndexing': 'Идёт индексация — граф строится после неё',
  'index.emptyAnswer': 'пустой ответ',
  'index.logNotCreated': 'журнал ещё не заведён',
  'graph.stopped': 'Построение графа остановлено',
  'graph.silent': (minutes: number) =>
    `aec-rag graph-add молчал ${minutes} мин — процесс остановлен. ` +
    'Добавленные документы остаются в графе.',
  'graph.parseFailed': 'не удалось разобрать ответ aec-rag graph-preview',
  'graph.notObject': 'aec-rag graph-preview ответил не объектом',
  'graph.noNumbers': 'в ответе aec-rag graph-preview нет чисел прогноза',
  'ingest.stopped': 'Индексация остановлена',
  'ingest.silent': (minutes: number) =>
    `aec-rag ingest молчал ${minutes} мин — процесс остановлен. ` +
    'Готовое сохранено; следующий запуск продолжит с места остановки.',
  'runner.noAnswerInTime': (command: string) => `aec-rag ${command} не ответил вовремя`,
  'runner.spawnFailed': (command: string, message: string) =>
    `не удалось запустить aec-rag ${command}: ${message}`,
  'runner.exitFailed': (command: string, code: number | null, detail: string) =>
    `aec-rag ${command} завершился с ошибкой (код ${code}): ${detail}`,
  'runner.noReport': (command: string) => `aec-rag ${command} не отчитался о результате`,
  'runner.parseAnswerFailed': (command: string, message: string) =>
    `не удалось разобрать ответ aec-rag ${command}: ${message}`,
  'runner.parseReportFailed': (command: string, message: string) =>
    `не удалось разобрать отчёт aec-rag ${command}: ${message}`,
  'runner.killedAfterMinutes': (command: string, minutes: number) =>
    `aec-rag ${command} не завершился за ${minutes} мин — процесс принудительно остановлен`,
  'runner.killedAfterSeconds': (command: string, seconds: number) =>
    `aec-rag ${command} не завершился за ${seconds} с — процесс принудительно остановлен`,
  'quote.noAnswerInTime': 'проверка выдержек не ответила вовремя',
  'quote.spawnFailed': (message: string) => `не удалось запустить проверку: ${message}`,
  'quote.writeBroken': 'проверка выдержек оборвалась на записи',
  'quote.exitCode': (code: number | null) => `код ${code}`,
  'quote.unreadable': 'проверка выдержек ответила неразборчиво',

  // --- Память ---------------------------------------------------------------
  'memory.readerNoAnswer': 'Читатель памяти не ответил',
  'memory.factsNotRead': 'Список фактов не прочитан',
  'memory.readerNoAnswerInTime': 'Читатель памяти не ответил вовремя',
  'memory.readerSpawnFailed': (message: string) =>
    `Не удалось запустить читатель памяти: ${message}`,
  'memory.remoteCoreOffline':
    'Ядро на другой машине не на связи — список фактов читается только у него',
  'memory.readProjectFailed': 'Не удалось прочитать память проекта',
  'memory.factNotNamed': 'Не сказано, какой факт удалить',
  'memory.deleteFactFailed': 'Не удалось удалить факт',
  'memory.readNoteFailed': 'Не удалось прочитать записку памяти',
  'memory.saveNoteFailed': 'Не удалось сохранить записку',
  'memory.autowriteFailed': 'Не удалось изменить автозапись',
  'memory.noteTooLong': (length: number, limit: number) =>
    `Записка длиннее предела ядра: ${length} знаков против ${limit}. ` +
    'Ядро вклеивает её в каждый ход целиком, поэтому сократите текст — ' +
    'подробности лучше держать в памяти проекта.',

  // --- Ядро, профили, подключение -------------------------------------------
  'rest.redacted': '[скрыто]',
  'rest.badRequest': (suffix: string) => `Ядро отклонило запрос${suffix}`,
  'rest.tokenRejected': 'Ядро не приняло токен сессии — перезапустите бэкенд в разделе «Шлюз»',
  'rest.notFound': (suffix: string) => `Не найдено${suffix}`,
  'rest.exists': (suffix: string) => `Уже существует${suffix}`,
  'rest.invalidForm': (suffix: string) => `Ядро не приняло данные формы${suffix}`,
  'rest.serverError': (status: number, suffix: string) =>
    `Ошибка на стороне ядра (${status})${suffix}`,
  'rest.rejected': (status: number, suffix: string) => `Запрос отклонён (${status})${suffix}`,
  'rest.timeout': (seconds: number) => `Ядро не ответило за ${seconds} с`,
  'rest.requestFailed': (message: string) => `Не удалось обратиться к ядру: ${message}`,
  'profile.invalidName': 'недопустимое имя профиля',
  'profile.deleteCurrent':
    'Это профиль, под которым сейчас работает ядро — сначала переключитесь на другой.',
  'profile.deleteDefault':
    'Профиль «default» — это сам домашний каталог hermes, удалять его приложение не даёт.',
  'profile.deleteConfirm': (name: string) =>
    `Удалить профиль «${name}»? Вместе с ним исчезнут его настройки, ключи, скилы и вся ` +
    'история его сессий — это отдельный каталог на диске, и восстановить его будет нечем.',
  'profile.deleteInUse':
    'Профиль не удалён: ядро держит его базу открытой, пока в этом запуске ' +
    'была сессия этого профиля. Закройте сессию и перезапустите приложение, ' +
    'затем повторите удаление.',
  'gateway.delegationKeyRefused':
    'Маршрут не сохранён: ключ модели в маршруте лёг бы в config.yaml открытым текстом. ' +
    'Выберите в маршруте настроенного провайдера — ключ останется в его настройках.',
  'gateway.backupOutputRefused':
    'Резервная копия не запущена: путь файла выбирается только в окне «Сохранить как».',
  'gateway.backupReadRefused':
    'Файлы резервных копий и папок backups окну не отдаются: в копии ключи открытым текстом. ' +
    'Сохранить копию можно в «Настройки → Резервная копия».',
  'gateway.backupRemote':
    'Резервная копия создаётся на компьютере, где работает агент. Сохраните её там: ' +
    'откройте «Настройки → Резервная копия» в приложении на сервере.',
  'secretFilter.notLoaded':
    'Фильтр секретов не загрузился, поэтому ход не отправлен: без него агент мог бы ' +
    'передать ключ или пароль наружу. Перезапустите приложение. Если повторится — ' +
    'подробности в журнале ядра (logs/errors.log профиля).',
  'providerKey.envWins': (envVar: string) =>
    `${envVar} задан в .env профиля — значение оттуда сильнее нашего. ` +
    'Уберите строку из .env и повторите.',
  'providerKey.noSafeStorage':
    'safeStorage недоступен на этой машине — ключ не сохранён (в открытом виде не пишем)',
  'providerKey.reservedName': (envVar: string) =>
    `${envVar} — не имя ключа: эта переменная управляет программами на машине, ` +
    'и ключ под таким именем не сохраняется.',
  'providerKey.coreElsewhere':
    'Ключ не сохранён: агент работает на другой машине, и ключи задаются там. На сервере AECPilot — ' +
    'значок в области уведомлений → «Ключи моделей…».',
  'providerKey.invalidValue':
    'Значение ключа не подходит: пустое, слишком длинное или с переводом строки.',
  'connection.noMachine': 'Не указана машина, к которой подключаться',
  'connection.serverNeedsSsh':
    'Ядро по этому адресу не отвечает. Если это ваш сервер AECPilot: с версии 0.3 вход на него — ' +
    'по SSH, без адреса и токена. Выберите «SSH» и укажите имя сервера.',
  'connection.badAddress': 'Адрес не похож на адрес сервера',
  'connection.unreachable': (why: string) => `Сервер по этому адресу не отвечает: ${why}`,
  'connection.noToken': 'Токен не задан',
  'connection.encryptFailed': (message: string) => `Не удалось зашифровать токен: ${message}`,
  'connection.plainTextConsent':
    'На этой машине нет безопасного хранилища ключей, поэтому токен можно ' +
    'сохранить только открытым текстом. Это отдельное согласие — подтвердите ' +
    'его, если так и нужно.',
  'connection.saveFailed': (message: string) =>
    `Не удалось сохранить настройку подключения: ${message}`,
  'ssh.noFreePort': 'нет свободного порта',
  'ssh.superseded': 'Подключение отменено: начато новое или подключение остановлено.',
  'ssh.coreNoAnswer':
    'Ядро на той машине не ответило вовремя. Проверьте, что оно там запускается, и попробуйте ещё раз.',
  'ssh.serverNotRunning':
    'На той машине установлен сервер AECPilot, но сейчас он не запущен. Запустите его там: значок AECPilot появится в области уведомлений.',
  'ssh.gatewayNotRunning': 'На той машине не запущен шлюз ядра.',
  'ssh.gatewayRefused': (why: string) => `Ядро на той машине не приняло подключение: ${why}`,
  'ssh.error.auth-failed':
    'Сервер не принял вход. Нужен вход по ключу без пароля: пароль спросить негде — у подключения нет терминала.',
  'ssh.error.host-key-changed':
    'Ключ сервера изменился с прошлого раза. Это либо переустановка сервера, либо подмена: проверьте у администратора, прежде чем убирать старый ключ из ~/.ssh/known_hosts.',
  'ssh.error.hermes-not-found':
    'На той машине не нашлось ядра. Если это сервер AECPilot, нужна версия 0.3 или новее, запущенная там хотя бы раз. Если Hermes — укажите полный путь к `hermes` в настройках подключения.',
  'ssh.error.timeout': 'Сервер не ответил вовремя. Проверьте адрес и доступность сети.',
  'ssh.error.unreachable': 'До сервера не достучаться: имя не разрешается или порт закрыт.',
  'ssh.error.unsupported-platform':
    'Оболочка на той машине не подходит: нужна командная строка Windows, PowerShell или оболочка вроде bash.',
  'ssh.error.update-required':
    'Ядро на той машине слишком старое для этого приложения — обновите его там.',
  'ssh.error.unknown': 'Подключиться не удалось. Подробности — в журнале приложения.',

  // --- Провайдеры индекса и памяти -------------------------------------------
  'provider.settingsPlace': 'окне «Индекс и память» (палитра команд, Ctrl+K)',
  'provider.notChosen': 'провайдер не выбран',
  'provider.noPresetAddress': (raw: string) =>
    `для провайдера «${raw}» нет OpenAI-совместимого адреса в таблице`,
  'provider.noBaseUrl': 'у своего адреса не указан base_url',
  'provider.noKeyVar': 'у своего адреса не указана переменная ключа',
  'provider.agentNoAddress': (raw: string, place: string) =>
    `агент работает через «${raw}» — у этого входа нет адреса с ключом для индекса и памяти; выберите провайдера в ${place}`,
  'provider.noRagModels': (place: string) =>
    `у своего адреса не выбраны модели RAG — укажите их в ${place}`,
  'provider.localNotReady': (place: string) =>
    `локальная модель эмбеддингов не скачана — нажмите «Скачать» в ${place}`,
  'provider.localNeedsExtraction': (place: string) =>
    `локальная модель только строит векторы — выберите модель разбора у другого провайдера в ${place}`,
  'dictation.remote':
    'диктовку распознаёт сервер: модель ставят на нём — значок AECPilot в трее, пункт «Диктовка»',
  'dictation.engineMissing':
    'в среде ядра нет пакетов распознавания речи — переустановите программу',
  'dictation.configFailed':
    'не удалось записать настройки диктовки в config.yaml — см. журнал приложения',
  'dictation.removeFailed': (detail: string) => `модель не удалена: ${detail}`,
  'dictation.notReady':
    'запись не отправлена: ядро сейчас не настроено распознавать речь на этой машине — откройте окно «Диктовка» (Ctrl+K → «Диктовка»)',
  'dictation.blocked':
    'модель на месте, но ядро не настроено распознавать речь на этой машине: настройки голоса в config.yaml профиля не удалось привести в порядок или ядро ещё запускается. Микрофон закрыт.',
  'dictation.noSpace': (mb: number) => `не хватает места на диске: нужно ${mb} МБ`,
  'dictation.removeBusy':
    'ядро ещё держит файл модели в памяти (до 15 минут после последней диктовки). Диктовка осталась включённой — повторите позже или после перезапуска программы.',
  'dictation.trayOff': 'Диктовка: скачать модель…',
  'dictation.trayOn': 'Диктовка включена — удалить модель…',
  'dictation.trayBusy': (percent: number) => `Диктовка: загрузка модели, ${percent} %`,
  'dictation.downloadTitle': 'Скачать модель диктовки на этот сервер?',
  'dictation.downloadDetail': (repo: string, mb: number, license: string) =>
    `Модель ${repo} с Hugging Face, ${mb} МБ, лицензия ${license}. Скачивается один раз, дальше ` +
    'распознавание работает без сети. Речь клиентов распознаёт этот сервер; в облако звук не уходит.',
  'dictation.downloadButton': 'Скачать и включить',
  'dictation.removeTitle': 'Выключить диктовку и удалить модель?',
  'dictation.removeDetail': 'Клиенты этого сервера больше не смогут диктовать.',
  'dictation.removeButton': 'Удалить',
  'dictation.failed': 'Диктовка: не получилось',
  'local.remote':
    'локальная модель работает только со своим ядром на этом компьютере; при подключении к серверу её ставят на сервере',
  'local.engineMissing': 'движок llama.cpp не установлен — нажмите «Скачать»',
  'local.modelMissing': (path: string) => `файл модели не найден: ${path}`,
  'local.startFailed': (detail: string) => `локальная модель не запустилась: ${detail}`,
  'local.keyIgnored':
    'движок локальной модели отвечает без ключа — он остановлен, чтобы им не пользовались чужие программы',
  'local.downloadFailed': (detail: string) => `загрузка не удалась: ${detail}`,
  'local.checksum':
    'скачанный файл не совпал с контрольной суммой — загрузка удалена, попробуйте ещё раз',
  'local.notGguf': 'выберите файл модели в формате .gguf',
  'local.badSource': 'адрес модели не из Hugging Face',
  'local.busy': 'загрузка уже идёт',
  'local.pickTitle': 'Файл модели эмбеддингов (.gguf)',
  'local.engineJob': (detail: string) => `движок llama.cpp: ${detail}`,
  'local.enginePaused':
    'загрузка движка приостановлена в окне локальных моделей ядра — продолжите её там, и установка пойдёт дальше',
  'local.noChecksum': (path: string) =>
    `Hugging Face не дал контрольную сумму файла ${path} — без неё модель не скачивается`,
  'local.crashed': (detail: string) =>
    `локальная модель падала трижды за 10 минут и больше не перезапускается: ${detail}`,
  'provider.noMemoryModels': (place: string) =>
    `у своего адреса не выбраны модели памяти — укажите их в ${place}`,
  'provider.noMemoryLlm': (place: string) =>
    `не выбрана модель, которая записывает факты памяти, — укажите её в ${place}`,
  'provider.localNotStarted': (model: string) =>
    `локальная модель «${model}» ещё ни разу не запускалась — память заработает, как только она поднимется`,
  'provider.dimsUnknown': (model: string, place: string) =>
    `ширина вектора модели «${model}» не измерена — выберите модель заново в ${place}`,
  'provider.warnIndexModel': (from: string, to: string) =>
    `Индекс проекта построен моделью «${from}», с этим выбором эмбеддинги считает «${to}». ` +
    'Векторы разных моделей несравнимы: после сохранения индекс попросит перестройку — ' +
    'в индикаторе индекса, с ценой до запуска.',
  'provider.warnMemoryModel': (from: string, to: string) =>
    `Память записана моделью «${from}», с этим выбором — «${to}». ` +
    `После сохранения «${to}» пересчитает все запомненные факты: тексты не меняются, а пока ` +
    'пересчёт идёт, агент вспоминает не всё.',
  'provider.notHttp': (url: string) => `адрес «${url}» не http(s)`,
  'provider.keyNotSet': (envVar: string) => `ключ ${envVar} не задан`,
  'provider.answered': (status: number) => `провайдер ответил ${status}`,
  'provider.networkError': 'ошибка сети',
  'provider.noAnswer': (reason: string) => `провайдер не ответил (${reason})`,
  'provider.profileNotFound': 'профиль ядра не найден',
  'provider.noModels': 'провайдер не назвал ни одной модели',
  'provider.badKeyVarName': (name: string) =>
    `имя переменной ключа «${name}»: латинские заглавные буквы, цифры и _`,
  'provider.profileNotFoundNotSaved': 'профиль ядра не найден — выбор не сохранён',
  'provider.noVectorInAnswer': 'в ответе нет вектора',
  'provider.dimsNotMeasured': (model: string, why: string) =>
    `ширина вектора модели «${model}» не измерена: ${why} — выбор не сохранён`,
  'provider.choiceNotWritten': 'файл выбора не записался — выбор не сохранён'
}

type Catalog = typeof ru

const en: Catalog = {
  'common.noProject': 'No project is open',
  'common.noProjectLc': 'no project is open',
  'common.sourceNotFound': 'Source not found',
  'common.fileNotFound': 'File not found',
  'common.fileNoAccess': 'No access to the file',
  'tasks.untitled': 'Untitled',
  'tasks.newTask': 'New task',
  'tasks.status.todo': 'To do',
  'tasks.status.inProgress': 'In progress',
  'tasks.status.blocked': 'Blocked',
  'tasks.status.review': 'In review',
  'tasks.status.done': 'Done',
  'tasks.status.cancelled': 'Cancelled',
  'tasks.notReady': 'The project tasks are not loaded yet',
  'tasks.agentRun.prompt': (title: string, id: string, due: string, body: string, files: string) =>
    `You are assigned the project task «${title}» (id ${id}${due ? `, due ${due}` : ''}).\n\n` +
    `${body || '(no description)'}\n\nThe task's attachments:\n${files}\n\n` +
    'Do the task. The project tasks are open to you through the aec-workbench tools (task_get and others). ' +
    'End with a summary for the person: what was done and what to check. ' +
    'The program writes it into the card as a comment and moves the task to review.',
  'tasks.agentRun.noFiles': 'none',
  'canvas.badName':
    'A canvas name: letters, digits, spaces and _ . ( ) -, up to 120 characters, no slashes',
  'canvas.agent.noCanvas': (name: string) => `No canvas «${name}»`,
  'canvas.agent.noShapes': 'Nothing to draw: give shapes or a Mermaid definition (mermaid)',
  'canvas.agent.tooMany': (max: number) => `Too many shapes at once: at most ${max}`,
  'canvas.agent.badShape': (index: number, type: string) =>
    `Shape ${index}: the type «${type}» is not supported (rectangle, ellipse, diamond, arrow, line, text)`,
  'canvas.agent.noObjects': 'There are no such objects on the canvas',
  'canvas.agent.tooLong': (max: number) =>
    `The Mermaid diagram is too long: at most ${max} characters`,
  'canvas.agent.idTaken': 'A shape id is already used on the canvas: give other ids or none',
  'canvas.agent.confirmCards': (count: number, name: string) =>
    `The agent wants to remove task cards (${count}) from the canvas «${name}». Accept?`,
  'canvas.send.prompt': (name: string, question: string, objects: string) =>
    `${question || 'Look at these canvas objects.'}\n\n` +
    `Selected on the canvas «${name}» (objects with ids; the canvas is open to you through canvas_read and canvas_draw):\n${objects}`,
  'canvas.send.nothing': 'Nothing is selected',
  'tasks.undo.canvas': 'Canvas «%s»',
  'tasks.agentRun.failed': (reason: string, text: string) =>
    `The agent did not finish the task (${reason})${text ? `: ${text}` : ''}`,
  'tasks.agentRun.interrupted': 'the turn was stopped',
  'tasks.agentRun.tooLong':
    'the turn runs longer than six hours; what the agent does next is in the task chat',
  'tasks.agentRun.lostLink':
    'the connection to the core dropped and the end of the turn did not reach here; the result is in the task chat',
  'tasks.agentRun.error': 'an error',
  'tasks.agentRun.notStarted': (error: string) =>
    `The agent could not take the task: ${error === 'no gateway' ? 'no connection to the core' : error}`,
  'tasks.plan.error.unknownTasks': (ids: string) => `No such tasks: ${ids}`,
  'tasks.plan.error.noTasks': 'Nothing to plan: there are no open tasks',
  'tasks.plan.error.unknownPerson': (id: string) => `No such person in the project: ${id}`,
  'tasks.plan.error.pinOutside': (id: string) =>
    `A task is pinned to someone left out of the plan: ${id}`,
  'tasks.plan.error.badStart': (value: string) => `The start date is not readable: ${value}`,
  'tasks.plan.gone': 'This plan draft is gone: it was applied, rejected or counted again',
  'tasks.plan.badDates':
    'The task dates are not readable: use YYYY-MM-DD, the due date not before the start',
  'tasks.plan.agentNote':
    'This is a draft on the Gantt chart; the cards have not changed. The person applies it with «Apply» in the Gantt window or rejects it.',
  'tasks.agent.noProject':
    'No project is open, its tasks are not available here (the «server + laptop» mode), or the request was started in another project',
  'tasks.agent.noTask': (id: string) => `No task ${id}`,
  'tasks.agent.declined': 'The person declined — nothing was changed',
  'tasks.agent.confirmDates': (count: number) =>
    `In this request the agent moves the dates of several tasks (${count}). Accept?`,
  'tasks.agent.confirmMany': (count: number) =>
    `The agent wants to change several tasks at once (${count}). Accept?`,
  'tasks.agent.confirmDelete': (title: string) =>
    `The agent wants to delete the task «${title}». Accept?`,
  'tasks.agent.confirmDeleteDetail':
    "The task's file will be deleted; its subtasks become top-level tasks. Undoing the agent's changes of this request brings it back.",
  'tasks.agent.confirmUndoConflict': (count: number) =>
    `These tasks were changed after the agent (${count}). Undo the agent's changes in them too, overwriting the later changes?`,
  'tasks.agent.nothingToUndo': 'The agent changed no tasks or canvases in this request',
  'tasks.agent.author': 'Agent',
  'tasks.agent.dialogTitle': 'Project tasks',
  'tasks.agent.allow': 'Accept',
  'tasks.agent.confirmUndo': (tasks: number, deletes: number) =>
    `Undo the agent's changes in tasks (${tasks})? The tasks it created will be deleted (${deletes}).`,
  'tasks.agent.confirmPeople': (count: number) =>
    `The agent wants to remove people from the assignee list (${count}). Accept?`,
  'tasks.agent.deny': 'Decline',
  'tasks.undo.people': 'People list',
  'tasks.undo.board': 'Board columns',
  'workbench.window.board': 'Project tasks — board',
  'workbench.window.gantt': 'Project tasks — Gantt chart',
  'workbench.window.canvas': (name: string) => `Canvas — ${name}`,
  'workbench.window.badRequest': 'Unknown task window',
  'workbench.window.unavailable':
    'Tasks and canvases work with the project files on this computer. In the «server + laptop» mode the project files are on the server, so the board, the Gantt chart and canvases are off here.',
  'common.notAFile': 'This is not a file',
  'common.notAFileDot': 'This is not a file.',
  'common.folderNotDocument': 'This is a folder, not a document',
  'common.fileTooLargeToView': 'The file is too large to view',
  'common.indexingAlreadyRunning': 'Indexing is already running',
  'common.noGatewayLc': 'no connection to the gateway',
  'common.noCoreConnectionLc': 'no connection to the core',
  'common.coreStillStarting':
    'The core is still starting — try again in a minute. If that does not help, restart the app',
  'plugins.updateAllRefused':
    'AECPilot does not update all plugins at once: each update goes through the trust check. Update the plugin from its card',
  'licenses.noticesMissing':
    'There is no license file here: it is built with the installer and lives in the folder of the installed program',

  'tray.show': 'Show AECPilot',
  'tray.quit': 'Quit AECPilot',
  'tray.startAtLogin': 'Start with Windows',
  'remoteProject.noFolder': 'the folder does not exist on the server or cannot be read',
  'remoteProject.folderRejected': (reason: string) =>
    `The server did not accept the folder as its working folder: ${reason}`,
  'remoteProject.serverDidNotOpen':
    'The server did not confirm opening the project within two minutes. Check that the AECPilot server is running (its tray icon on the server) and try again.',
  'remoteProject.scanOnServer':
    'The server scans on its own schedule — including while this app is closed.',
  'remoteProject.requestFailed': (reason: string) =>
    `Could not pass the request to the server: ${reason}`,
  'remoteProject.serverDidNotAnswer':
    'The server did not answer within a minute and a half. Check that the AECPilot server is running and try again.',
  'remoteProject.wholeIndexOnly':
    'On a server the whole project is indexed at once: indexing a part or rebuilding is done on the server itself.',
  'connection.clientHasNoCore':
    'This is an app-only installation with no core of its own. Connect to a server.',
  'serverTray.tooltip': 'AECPilot — server',
  'serverTray.running': 'AECPilot server is running',
  'serverTray.starting': 'AECPilot server is starting…',
  'serverTray.failed': 'AECPilot server did not start — see the log',
  'serverTray.copyAddress': 'Copy the connection address',
  'serverTray.cancel': 'Cancel',
  'serverTray.copied': (address) => `Copied: ${address}. On the laptop: Settings → Gateways → SSH.`,
  'serverTray.quit': 'Stop the server',
  'serverTray.keys': 'Model keys…',
  'serverKeys.title': 'AECPilot — model keys',
  'serverKeys.intro':
    'Provider keys for the core and indexing on this server. They are stored encrypted here and never sent over the network; this window never shows a stored value.',
  'serverKeys.stored': 'stored',
  'serverKeys.notStored': 'not set',
  'serverKeys.envWins': 'set in the profile .env — that value wins',
  'serverKeys.name': 'Variable',
  'serverKeys.value': 'Key',
  'serverKeys.save': 'Save',
  'serverKeys.remove': 'Remove',
  'serverKeys.close': 'Close',
  'serverKeys.saving': 'Saving and restarting the core…',
  'serverKeys.saved': 'Key saved, core restarted.',
  'serverKeys.removed': 'Key removed, core restarted.',
  'serverKeys.restartFailed': (reason) => `Key saved, but the core did not restart: ${reason}`,
  'serverKeys.badName':
    'A variable name is capital Latin letters, digits and “_”, for example GEMINI_API_KEY; system variables (PATH, PYTHON…, NODE_… and the like) cannot hold a key.',
  'serverKeys.emptyKey': 'Enter a key.',
  'serverKeys.badKey':
    'A key is one line without control characters, at most 8192 characters long.',
  'serverKeys.noEncryption':
    'Encryption is not available on this machine — the key was not saved (we never write it in plain text).',
  'crash.message': 'The AECPilot window stopped',
  'crash.detail':
    'Reloading did not help or is not possible. Saved chats are kept. Load the window again or close it; the log shows what happened.',
  'crash.reload': 'Load again',
  'crash.close': 'Close the window',
  'quit.buttonQuit': 'Quit',
  'quit.buttonStay': 'Stay',
  'quit.andMore': (remaining) => `• and ${remaining} more`,
  'quit.oneChat': 'The agent is still working in one chat.',
  'quit.manyChats': (count) => `The agent is still working in ${count} chats.`,
  'quit.detail':
    'Quitting will stop it mid-turn. Anything it has not finished writing will be lost.',
  'attach.empty': 'empty file',
  'attach.tooLarge': 'the file is too large',
  'attach.readForbidden':
    'the file is outside the project and its source folders — only project files, attachments and files you picked can be read',
  'preview.navMessageHost': (host) => `The page redirects to ${host}`,
  'preview.navMessageOther': 'The page redirects to another address',
  'preview.navDetail': (address) =>
    `The open page is trying to navigate to:\n${address}\n\n` +
    'This is a different site, not another page of the same site. Everything written ' +
    'in the address goes there with it — so the decision is yours.',
  'preview.navGo': 'Go',
  'preview.navStay': 'Stay',

  'device.sourcesUnknown':
    'The list of source folders could not be read, so check whether the action touches one of them.',
  'device.source': (path) => `This touches the source folder “${path}” — sources are read-only.`,
  'device.command': (text) => `Run a command: ${text}`,
  'device.background': (text) => `Start a background command: ${text}`,
  'device.folder': (path) => `Folder: ${path}.`,
  'device.read': (path) => `Read a file: ${path}`,
  'device.write': (path) => `Write a file: ${path}`,
  'device.edit': (path) => `Change files: ${path}`,
  'device.search': (path) => `Search in files: ${path}`,
  'device.screen': 'Control the screen, mouse and keyboard',
  'device.poll': 'Check on a command running in the background',
  'device.other': (tool) => `Action of the tool “${tool}”`,
  'chat.emptyMessage': 'empty message',
  'chat.unknownTarget': 'unknown send target',
  'chat.windowShotGone': 'The window picture has expired. Remove it or take a new one.',
  'chat.projectNotOpen': 'no project is open',
  'window.sessionMissing': 'session id is not specified',
  'window.sessionBroken': 'session id is malformed',
  'window.tabMissing': 'tab id is not specified',
  'window.tabBroken': 'tab id is malformed',

  'preview.fileGone': 'The file is not on disk — it may have been deleted or renamed',
  'preview.readFailed': (message) => `Could not read the file: ${message}`,
  'preview.remoteNoWatch': 'The files are on the core’s machine — they cannot be watched from here',
  'preview.watchFailed': (message) => `Could not start watching: ${message}`,
  'preview.nothingToSave': 'Nothing to save',
  'preview.saveFailed': (message) => `Could not save: ${message}`,
  'preview.remoteCannotOpen': 'The file is on the core’s machine — it cannot be opened here',
  'preview.guestNotFound': 'Preview guest not found',
  'preview.captureFailed': (message) => `Could not capture the preview: ${message}`,
  'preview.captureEmpty': 'The preview snapshot is empty',
  'preview.externalOnly':
    'Only the project page, a file you picked, or something the preview exported itself can be opened in the browser',
  'preview.watchOutside':
    'The file is outside the project and its source folders, so the program does not open it',
  'preview.writeOutside':
    'Only a file inside the project or one picked in the dialog can be saved to',
  'reveal.outside':
    'Only a file inside the project or a connected source folder can be shown in its folder',
  'document.outside':
    'The file is outside the project and its source folders, so the program does not open it',
  'report.exportOutside':
    'The export is written beside the report, so the report must be in the project folder. The program does not change source folders',
  'artifact.pathMissing': 'no path specified',
  'artifact.isLink': 'this is a link, not a file',
  'artifact.controlChars': 'the path contains control characters',
  'artifact.relativeNoProject': 'the path is relative and no project is open',
  'link.missing': 'no link specified',
  'link.tooLong': 'the link is too long',
  'link.notUrl': 'the link could not be parsed as a URL',
  'link.schemeForbidden': (protocol) => `the ${protocol} scheme is not allowed`,
  'files.liveOnCoreMachine':
    'The core runs on another machine — this file has no path on your computer.',
  'files.notFoundOnCore': 'File not found on the core’s machine',
  'files.readFailedOnCore': (text) => `Could not read the file on the core’s machine: ${text}`,
  'files.badFileAnswer': 'The core returned the file in an unrecognizable form',
  'saveOut.remoteRefused':
    'This image is on the internet. Open its link in the browser and save it ' +
    'from there — the app does not download files over the network in place of the dialog.',
  'saveOut.noAddress': 'The image address is not specified.',
  'saveOut.controlChars': 'The address contains control characters.',
  'saveOut.brokenDataUrl': 'Could not read the image: the data: address is corrupted.',
  'saveOut.saveTextTitle': 'Save',
  'saveOut.schemeRefused': (scheme) => `The app does not save addresses of the form “${scheme}:”.`,
  'saveOut.outsideProject':
    'Only files inside the project’s working folder can be saved. This file is ' +
    'outside it — open it in File Explorer.',
  'saveOut.writeFailed': (message) => `Could not write the file: ${message}`,
  'saveOut.fileGone': 'The file is not on disk — it may have been deleted or renamed.',
  'saveOut.backupRefused': 'This is not an agent backup file, so it cannot be saved.',
  'saveOut.imageEmpty': 'The image is empty — there is nothing to save.',
  'saveOut.downloadFailed': (why) => `Could not download the image: ${why}`,
  'saveOut.notAnImage': 'This address does not hold an image, so it cannot be saved.',
  'saveOut.imageTooLarge': 'The image is larger than 25 MB — save it from the browser.',
  'sheet.noSheets': 'The workbook has no sheets',
  'sheet.fileTooBig': 'The workbook is over 50 MB — open it in Excel',
  'sheet.unpackedTooBig': 'The workbook unpacks to over 400 MB — open it in Excel',
  'trash.failed': (message) => `Could not move to the Recycle Bin: ${message}`,

  'path.controlChars': 'The path contains forbidden control characters',
  'path.devicePrefix': 'Device path prefixes (\\\\?\\, \\\\.\\) are not supported',
  'path.colon': 'The path cannot contain “:”',
  'path.empty': 'The path cannot be empty',
  'vault.relativeInside': 'The path must be relative and inside the project',
  'vault.cannotLeave': 'The path cannot leave the project',
  'vault.leaves': 'The path leaves the project',
  'vault.symlink': 'The path leads outside the project through a symlink',
  'vault.serviceFolder': 'Access to the .aecpilot service folder is forbidden',
  'vault.projectChanged':
    'The project this file was opened from was not opened in this run — the edit was not written',
  'vault.rootOperation': 'This operation on the project folder itself is not allowed',
  'vault.isProjectFolder': 'This is a project folder, not a document',
  'vault.nameEmpty': 'The name cannot be empty',
  'vault.nameForbiddenChars': 'The name contains forbidden characters: < > : " / \\ | ? *',
  'vault.nameInvalid': 'Invalid name',
  'vault.nameEndsDotOrSpace': 'The name cannot end with a dot or a space',
  'vault.nameReserved': 'This name is reserved by Windows (CON, PRN, AUX, NUL, COM1-9, LPT1-9)',
  'vault.nameExists': 'A file or folder with this name already exists',
  'source.relativeInside': 'The path must be relative and inside the source',
  'source.cannotLeave': 'The path cannot leave the source',
  'source.leaves': 'The path leaves the source',
  'source.symlink': 'The path leads outside the source through a symlink',
  'source.isSourceFolder': 'This is a source folder, not a document',
  'source.notConnected': (id) => `Source “${id}” is not connected`,

  'project.agentsExists':
    'The folder already has its own AGENTS.md — it will stay unchanged, and only the missing project structure will be added',
  'project.aecpilotForeign':
    'The folder already contains a folder or file “.aecpilot” that does not belong to this project — it will stay unchanged',
  'project.pathIsFile': 'The given path is a file, not a folder',
  'project.aecpilotIsFile': '“.aecpilot” is occupied by a file — move or rename it to continue',
  'project.createFailed': (message) => `Could not create the project: ${message}`,
  'project.nameEmpty': 'the project name cannot be empty',
  'project.pickInDialog': 'the project folder has to be picked in the folder dialog',
  'project.forgetOpen': 'the open project cannot be taken off the list — open another one first',
  'remoteProject.renameOnServer':
    'the project lives on the server — rename it on the machine the server runs on',
  'project.templateReadFailed': (message) => `could not read the AGENTS.md template: ${message}`,
  'project.alreadyProject':
    'This folder is already an AECPilot project — open it through “Open project”',
  'project.folderNotFound': 'Folder not found',
  'project.folderUnavailable': (message) => `The folder is unavailable: ${message}`,
  'project.jsonBroken': 'The .aecpilot/project.json file is damaged (invalid JSON)',
  'project.jsonInvalid': (details) => `Invalid project.json: ${details}`,
  'project.wikiLanguageEmpty': 'The wiki language cannot be empty',
  'project.scanIntervalPositive': 'The scan interval must be greater than zero',
  'project.extractionLanguageTrim': 'The extraction language must not start or end with a space',
  'project.jsonWriteFailed': 'could not write project.json',
  'project.sourcePathUnavailable':
    'The path is unavailable right now — the source will be added as unavailable',
  'project.jsonInvalidAfterAdd': (details) => `Invalid project.json after adding: ${details}`,
  'project.jsonSaveFailed': (message) => `Could not save project.json: ${message}`,

  'index.pickFileOrFolder': 'Select a file or folder',
  'index.waitIndexing': 'Indexing is in progress — wait for it to finish',
  'index.waitGraph': 'A graph is being built — wait for it to finish',
  'index.folderRemoved': (name) =>
    `The folder “${name}” was removed from the index — restore it as a whole`,
  'index.pickProjectFileOrFolder': 'Select a project file or folder',
  'index.graphBuildingEnableAfter': 'A graph is being built — turn this on after it finishes',
  'index.indexingRemoveAfter': 'Indexing is in progress — remove this after it finishes',
  'index.graphBuildingRemoveAfter': 'A graph is being built — remove this after it finishes',
  'index.graphAlreadyBuilding': 'The graph is already being built',
  'index.graphAfterIndexing': 'Indexing is in progress — the graph is built after it',
  'index.emptyAnswer': 'empty answer',
  'index.logNotCreated': 'the log has not been created yet',
  'graph.stopped': 'Graph building stopped',
  'graph.silent': (minutes) =>
    `aec-rag graph-add was silent for ${minutes} min — the process was stopped. ` +
    'The documents added so far stay in the graph.',
  'graph.parseFailed': 'could not parse the aec-rag graph-preview answer',
  'graph.notObject': 'aec-rag graph-preview did not answer with an object',
  'graph.noNumbers': 'the aec-rag graph-preview answer has no forecast numbers',
  'ingest.stopped': 'Indexing stopped',
  'ingest.silent': (minutes) =>
    `aec-rag ingest was silent for ${minutes} min — the process was stopped. ` +
    'What was finished is saved; the next run will resume where it stopped.',
  'runner.noAnswerInTime': (command) => `aec-rag ${command} did not respond in time`,
  'runner.spawnFailed': (command, message) => `could not start aec-rag ${command}: ${message}`,
  'runner.exitFailed': (command, code, detail) =>
    `aec-rag ${command} failed (code ${code}): ${detail}`,
  'runner.noReport': (command) => `aec-rag ${command} did not report a result`,
  'runner.parseAnswerFailed': (command, message) =>
    `could not parse the aec-rag ${command} answer: ${message}`,
  'runner.parseReportFailed': (command, message) =>
    `could not parse the aec-rag ${command} report: ${message}`,
  'runner.killedAfterMinutes': (command, minutes) =>
    `aec-rag ${command} did not finish within ${minutes} min — the process was forcibly stopped`,
  'runner.killedAfterSeconds': (command, seconds) =>
    `aec-rag ${command} did not finish within ${seconds} s — the process was forcibly stopped`,
  'quote.noAnswerInTime': 'the quote check did not respond in time',
  'quote.spawnFailed': (message) => `could not start the check: ${message}`,
  'quote.writeBroken': 'the quote check broke off while being written to',
  'quote.exitCode': (code) => `code ${code}`,
  'quote.unreadable': 'the quote check gave an unreadable answer',

  'memory.readerNoAnswer': 'The memory reader did not respond',
  'memory.factsNotRead': 'The fact list was not read',
  'memory.readerNoAnswerInTime': 'The memory reader did not respond in time',
  'memory.readerSpawnFailed': (message) => `Could not start the memory reader: ${message}`,
  'memory.remoteCoreOffline':
    'The core on the other machine is offline — the fact list can only be read there',
  'memory.readProjectFailed': 'Could not read the project memory',
  'memory.factNotNamed': 'It was not said which fact to delete',
  'memory.deleteFactFailed': 'Could not delete the fact',
  'memory.readNoteFailed': 'Could not read the memory note',
  'memory.saveNoteFailed': 'Could not save the note',
  'memory.autowriteFailed': 'Could not change auto-write',
  'memory.noteTooLong': (length, limit) =>
    `The note is longer than the core’s limit: ${length} characters against ${limit}. ` +
    'The core pastes it into every turn in full, so shorten the text — ' +
    'details are better kept in the project memory.',

  'rest.redacted': '[hidden]',
  'rest.badRequest': (suffix) => `The core rejected the request${suffix}`,
  'rest.tokenRejected':
    'The core did not accept the session token — restart the backend in the “Gateway” section',
  'rest.notFound': (suffix) => `Not found${suffix}`,
  'rest.exists': (suffix) => `Already exists${suffix}`,
  'rest.invalidForm': (suffix) => `The core did not accept the form data${suffix}`,
  'rest.serverError': (status, suffix) => `Core-side error (${status})${suffix}`,
  'rest.rejected': (status, suffix) => `Request rejected (${status})${suffix}`,
  'rest.timeout': (seconds) => `The core did not respond within ${seconds} s`,
  'rest.requestFailed': (message) => `Could not reach the core: ${message}`,
  'profile.invalidName': 'invalid profile name',
  'profile.deleteCurrent':
    'This is the profile the core is currently running as — switch to another one first.',
  'profile.deleteDefault':
    'The “default” profile is the hermes home directory itself — the app does not allow deleting it.',
  'profile.deleteConfirm': (name) =>
    `Delete the profile “${name}”? Its settings, keys, skills and the whole ` +
    'session history will disappear with it — it is a separate directory on disk, and it cannot be restored.',
  'profile.deleteInUse':
    'The profile was not deleted: the core keeps its database open while this ' +
    'profile had a session in this run. Close the session and restart the app, ' +
    'then repeat the deletion.',
  'gateway.delegationKeyRefused':
    'The route was not saved: a model key in a route would land in config.yaml as plain text. ' +
    'Pick a configured provider for the route — its key stays in that provider’s settings.',
  'gateway.backupOutputRefused':
    'The backup was not started: the file location is chosen only in the Save As dialog.',
  'gateway.backupReadRefused':
    'Backup files and backups folders are not served to the window: a backup holds keys in plain text. ' +
    'Save a backup in Settings → Backup.',
  'gateway.backupRemote':
    'A backup is made on the computer the agent runs on. Save it there: ' +
    'open Settings → Backup in the app on the server.',
  'secretFilter.notLoaded':
    'The secret filter did not load, so the turn was not sent: without it the agent could ' +
    'pass a key or password outside. Restart the app. If it repeats — ' +
    'see the core log (the profile’s logs/errors.log).',
  'providerKey.envWins': (envVar) =>
    `${envVar} is set in the profile’s .env — the value there overrides ours. ` +
    'Remove the line from .env and try again.',
  'providerKey.noSafeStorage':
    'safeStorage is unavailable on this machine — the key was not saved (we do not write it in plain text)',
  'providerKey.reservedName': (envVar) =>
    `${envVar} is not a key name: this variable steers programs on the machine, ` +
    'and a key is not saved under it.',
  'providerKey.coreElsewhere':
    'The key was not saved: the agent runs on another machine, and its keys are set there. On an ' +
    'AECPilot server — the notification area icon → “Model keys…”.',
  'providerKey.invalidValue': 'The key value does not fit: empty, too long or with a line break.',
  'connection.noMachine': 'No machine to connect to is specified',
  'connection.serverNeedsSsh':
    'No core answers at this address. If it is your AECPilot server: since version 0.3 you sign in ' +
    'to it over SSH, without an address or a token. Choose “SSH” and name the server.',
  'connection.badAddress': 'The address does not look like a server address',
  'connection.unreachable': (why) => `No server answers at this address: ${why}`,
  'connection.noToken': 'The token is not set',
  'connection.encryptFailed': (message) => `Could not encrypt the token: ${message}`,
  'connection.plainTextConsent':
    'This machine has no secure key storage, so the token can only be ' +
    'saved as plain text. This is a separate consent — confirm it ' +
    'if that is what you want.',
  'connection.saveFailed': (message) => `Could not save the connection setting: ${message}`,
  'ssh.noFreePort': 'no free port',
  'ssh.superseded': 'The connection was cancelled: a new one started or it was stopped.',
  'ssh.coreNoAnswer':
    'The core on that machine did not respond in time. Check that it starts there and try again.',
  'ssh.serverNotRunning':
    'An AECPilot server is installed on that machine, but it is not running. Start it there: the AECPilot icon will appear in the notification area.',
  'ssh.gatewayNotRunning': 'The core gateway is not running on that machine.',
  'ssh.gatewayRefused': (why) => `The core on that machine did not accept the connection: ${why}`,
  'ssh.error.auth-failed':
    'The server did not accept the login. Key-based login without a password is required: there is nowhere to ask for a password — the connection has no terminal.',
  'ssh.error.host-key-changed':
    'The server key has changed since last time. Either the server was reinstalled or it is being impersonated: check with the administrator before removing the old key from ~/.ssh/known_hosts.',
  'ssh.error.hermes-not-found':
    'The core was not found on that machine. An AECPilot server must be version 0.3 or newer and have been started there at least once. For Hermes, specify the full path to `hermes` in the connection settings.',
  'ssh.error.timeout':
    'The server did not respond in time. Check the address and network availability.',
  'ssh.error.unreachable':
    'The server cannot be reached: the name does not resolve or the port is closed.',
  'ssh.error.unsupported-platform':
    'The login shell on that machine is not supported: the Windows command prompt, PowerShell or a bash-like shell is required.',
  'ssh.error.update-required':
    'The core on that machine is too old for this app — update it there.',
  'ssh.error.unknown': 'Could not connect. Details are in the app log.',

  'provider.settingsPlace': 'the “Index and memory” window (command palette, Ctrl+K)',
  'provider.notChosen': 'no provider chosen',
  'provider.noPresetAddress': (raw) =>
    `there is no OpenAI-compatible address in the table for the provider “${raw}”`,
  'provider.noBaseUrl': 'the custom address has no base_url',
  'provider.noKeyVar': 'the custom address has no key variable',
  'provider.agentNoAddress': (raw, place) =>
    `the agent works through “${raw}” — this sign-in has no address with a key for the index and memory; choose a provider in ${place}`,
  'provider.noRagModels': (place) =>
    `no RAG models are chosen for the custom address — set them in ${place}`,
  'provider.localNotReady': (place) =>
    `the local embedding model is not downloaded — press “Download” in ${place}`,
  'provider.localNeedsExtraction': (place) =>
    `the local model only builds vectors — choose an extraction model from another provider in ${place}`,
  'dictation.remote':
    'dictation is recognised by the server: the model is set up there — the AECPilot tray icon, “Dictation”',
  'dictation.engineMissing':
    'the core has no speech recognition packages — reinstall the application',
  'dictation.configFailed':
    'the dictation settings could not be written to config.yaml — see the application log',
  'dictation.removeFailed': (detail) => `the model was not removed: ${detail}`,
  'dictation.notReady':
    'the recording was not sent: the core is not set to recognise speech on this machine — open the “Dictation” dialog (Ctrl+K → “Dictation”)',
  'dictation.blocked':
    'the model is in place, but the core is not set to recognise speech on this machine: the voice settings in the profile’s config.yaml could not be put in order, or the core is still starting. The microphone stays closed.',
  'dictation.noSpace': (mb) => `not enough disk space: ${mb} MB needed`,
  'dictation.removeBusy':
    'the core still holds the model file in memory (up to 15 minutes after the last dictation). Dictation stays on — try again later or after a restart.',
  'dictation.trayOff': 'Dictation: download the model…',
  'dictation.trayOn': 'Dictation is on — remove the model…',
  'dictation.trayBusy': (percent) => `Dictation: downloading the model, ${percent}%`,
  'dictation.downloadTitle': 'Download the dictation model to this server?',
  'dictation.downloadDetail': (repo, mb, license) =>
    `Model ${repo} from Hugging Face, ${mb} MB, ${license} license. Downloaded once; recognition then ` +
    'works offline. This server recognises the clients’ speech; no sound goes to a cloud.',
  'dictation.downloadButton': 'Download and turn on',
  'dictation.removeTitle': 'Turn dictation off and remove the model?',
  'dictation.removeDetail': 'Clients of this server will no longer be able to dictate.',
  'dictation.removeButton': 'Remove',
  'dictation.failed': 'Dictation: it did not work',
  'local.remote':
    'the local model works only with this computer’s own core; when connected to a server it is set up on the server',
  'local.engineMissing': 'the llama.cpp engine is not installed — press “Download”',
  'local.modelMissing': (path) => `model file not found: ${path}`,
  'local.startFailed': (detail) => `the local model did not start: ${detail}`,
  'local.keyIgnored':
    'the local model engine answers without its key — it was stopped so other programs cannot use it',
  'local.downloadFailed': (detail) => `download failed: ${detail}`,
  'local.checksum': 'the downloaded file did not match its checksum — it was removed, try again',
  'local.notGguf': 'choose a model file in the .gguf format',
  'local.badSource': 'the model address is not a Hugging Face one',
  'local.busy': 'a download is already running',
  'local.pickTitle': 'Embedding model file (.gguf)',
  'local.engineJob': (detail) => `llama.cpp engine: ${detail}`,
  'local.enginePaused':
    'the engine download is paused in the core’s local models screen — resume it there and the install goes on',
  'local.noChecksum': (path) =>
    `Hugging Face gave no checksum for ${path} — the model is not downloaded without one`,
  'local.crashed': (detail) =>
    `the local model crashed three times in 10 minutes and is no longer restarted: ${detail}`,
  'provider.noMemoryModels': (place) =>
    `no memory models are chosen for the custom address — set them in ${place}`,
  'provider.noMemoryLlm': (place) =>
    `no model is chosen to write memory facts — set it in ${place}`,
  'provider.localNotStarted': (model) =>
    `the local model “${model}” has never been started — memory works as soon as it is up`,
  'provider.dimsUnknown': (model, place) =>
    `the vector width of the model “${model}” has not been measured — choose the model again in ${place}`,
  'provider.warnIndexModel': (from, to) =>
    `The project index was built with the model “${from}”; with this choice, embeddings are computed by “${to}”. ` +
    'Vectors of different models are not comparable: after saving, the index will ask for a rebuild — ' +
    'in the index indicator, with the cost shown before it starts.',
  'provider.warnMemoryModel': (from, to) =>
    `Memory was written with the model “${from}”; with this choice — “${to}”. ` +
    `After saving, “${to}” re-embeds every remembered fact: the texts stay the same, and ` +
    'until it is done the agent does not recall everything.',
  'provider.notHttp': (url) => `the address “${url}” is not http(s)`,
  'provider.keyNotSet': (envVar) => `the key ${envVar} is not set`,
  'provider.answered': (status) => `the provider answered ${status}`,
  'provider.networkError': 'network error',
  'provider.noAnswer': (reason) => `the provider did not respond (${reason})`,
  'provider.profileNotFound': 'core profile not found',
  'provider.noModels': 'the provider did not list any models',
  'provider.badKeyVarName': (name) =>
    `key variable name “${name}”: Latin capital letters, digits and _ only`,
  'provider.profileNotFoundNotSaved': 'core profile not found — the choice was not saved',
  'provider.noVectorInAnswer': 'the answer has no vector',
  'provider.dimsNotMeasured': (model, why) =>
    `the vector width of the model “${model}” was not measured: ${why} — the choice was not saved`,
  'provider.choiceNotWritten': 'the choice file was not written — the choice was not saved'
}

export const mainCatalog = { en, ru }

export type MainCatalogKey = keyof Catalog
