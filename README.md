# FullHouse X

Многопользовательский Texas Hold'em с Express, Socket.IO, Telegram Mini App и ИИ-дилером.

## Возможности

- Игра в реальном времени через Socket.IO (на serverless-хостинге — автоматический переход на опрос REST).
- Полные правила: блайнды (в т.ч. хедз-ап), минимальный рейз, олл-ин, побочные банки, делёж с нечётной фишкой.
- Таймер хода 45 с (авто-чек/фолд), автоматическая следующая раздача через 7 с после вскрытия.
- Счёт фишек: 5 000 при регистрации, бай-ин при входе за стол, возврат при выходе, докупка.
- Колесо Фортуны: бесплатный спин раз в 4 часа, приз выбирает сервер.
- Бот: `/new` — создать стол, `/room КОД` — пригласить, `/balance` — баланс.

Все фишки игровые, без реальных денег. Аккаунты, столы и счета хранятся в памяти процесса — для продакшена нужна база данных.

## Локальный запуск

```powershell
npm install
Copy-Item .env.example .env
npm run dev
```

Откройте `http://localhost:3000` (или порт из `PORT` в `.env`). Тесты: `npm test`. Для Telegram задайте `BOT_TOKEN` и `NETLIFY_SITE_URL`.

## Telegram

1. Создайте бота через `@BotFather` и добавьте `BOT_TOKEN` в `.env`.
2. Для Mini App установите HTTPS-URL сайта через `/setdomain` или `/setmenubutton`.
3. Сервер проверяет подпись `initData`, возраст `auth_date` и Telegram-пользователя.
4. Команда `/room KMPQXZ` создаёт ссылку-приглашение в указанную комнату.
5. Для Netlify используйте webhook вместо polling:

```text
TELEGRAM_WEBHOOK_URL=https://your-site.netlify.app/api/telegram/webhook
TELEGRAM_WEBHOOK_SECRET=случайная-длинная-строка
```

## Netlify

```powershell
npm install
npm run build
npx netlify-cli deploy --prod
```

Задеплойте каталог `public` и Functions. В переменных Netlify задайте `JWT_SECRET`, `BOT_TOKEN`, `NETLIFY_SITE_URL`, `TELEGRAM_WEBHOOK_URL`, `TELEGRAM_WEBHOOK_SECRET` и `ALLOWED_ORIGINS`.

Приложение использует REST и опрос стола на Netlify: полные WebSockets поддерживаются локальным сервером и на хостинге с persistent Node/WebSocket-сервисом. Для production-синхронизации используйте отдельный Node-сервис для Socket.IO или Netlify Partner-провайдера WebSockets.

Основной логотип приложения находится в `public/Gemini_Generated_Image_d73f165582c1ac20.png` и подключён через `#siteLogo` в `public/index.html`.

