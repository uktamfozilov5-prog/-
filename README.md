# FullHouse X

Многопользовательский Texas Hold'em с Express, Socket.IO, Telegram Mini App и ИИ-дилером.

## Локальный запуск

```powershell
npm install
Copy-Item .env.example .env
npm run dev
```

Откройте `http://localhost:3000`. Для Telegram задайте `BOT_TOKEN` и `NETLIFY_SITE_URL`.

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

Задеплойте каталог `public` и Functions. В переменных Netlify задайте `JWT_SECRET`, `BOT_TOKEN`, `NETLIFY_SITE_URL`, `NETLIFY_IDENTITY_URL`, `TELEGRAM_WEBHOOK_URL`, `TELEGRAM_WEBHOOK_SECRET` и `ALLOWED_ORIGINS`.

Включите Netlify Identity в настройках сайта и включите регистрацию. Добавьте используемый домен в разрешённые External URL.

В Netlify откройте `Site configuration -> Identity -> Enable Identity`, затем `Registration preferences -> Open` для обычной регистрации. Для входа через email используйте встроенную форму приложения или Enable Identity Widget.

Приложение использует REST и опрос стола на Netlify: полные WebSockets поддерживаются локальным сервером и на хостинге с persistent Node/WebSocket-сервисом. Для production-синхронизации используйте отдельный Node-сервис для Socket.IO или Netlify Partner-провайдера WebSockets.

