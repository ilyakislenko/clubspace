# ClubSpace — Production Deploy

One-host Docker Compose deploy: the NestJS API, Postgres, Redis, MinIO object
storage, the video worker, the admin panel, the public site and the member web
app (PWA), all behind Caddy with automatic Let's Encrypt TLS. Sized for a home
server or a small VPS.

Read this top to bottom the first time. The steps are ordered so nothing is
referenced before it exists.

## Запуск с нуля за час (облачный сервер Selectel / Timeweb)

Путь для одного арендованного сервера без DevOps-инженера. Всё ниже делает
`deploy/bootstrap.sh`; руками — только то, что требует ваших аккаунтов (DNS,
почта, S3, Telegram). Остальная часть документа (на английском) — справочник.

Кит прогнан на чистой Ubuntu 24.04 (2 vCPU / 6 ГБ + swap 4 ГБ, ноябрь 2026):
`bootstrap.sh` от первой команды до «Готово» — около 50 минут, почти всё —
первая сборка пяти образов (server с video-worker ~35 мин, admin, client и pwa
по ~3–5 мин). Обновление `update.sh` пересобирает всё и занимает ~20 минут.
Стек в простое занимает ~0,9 ГБ RAM; пик сборки — ~5 ГБ вместе со swap, так
что 8 ГБ хватает с запасом.

### 0. Что купить и получить до деплоя (чек-лист)

Соберите всё заранее — в день запуска останется только скопировать значения.

- [ ] **Сервер:** облачный сервер Selectel, Ubuntu 24.04 LTS, 2 vCPU / 8 ГБ /
      80 ГБ (меньше 8 ГБ не берите — сборка не поместится), публичный IPv4,
      ваш SSH-ключ. → **IP сервера**.
- [ ] **Домен** и доступ к его DNS (у регистратора или в DNS-хостинге
      Selectel). Записи — поимённо, `<IP>` — адрес сервера:

      | Имя | Тип | Значение | Когда |
      |---|---|---|---|
      | `api` | A | `<IP>` | до запуска |
      | `admin` | A | `<IP>` | до запуска |
      | `app` | A | `<IP>` | до запуска |
      | `pwa` | A | `<IP>` | до запуска |
      | `s3` | A | `<IP>` | до запуска |
      | `@` (сам домен) | TXT | ключ владения доменом от почтового сервиса | шаг 3 |
      | `selcloud._domainkey` (или селектор вашего сервиса) | TXT | DKIM от почтового сервиса | шаг 3 |
      | `@` | TXT | SPF: `v=spf1 include:spf.mail.selcloud.ru ~all` (для Selectel) | шаг 3 |
      | `_dmarc` | TXT | `v=DMARC1; p=none; rua=mailto:<ваш ящик>` | шаг 3 |

- [ ] **Почта для кодов входа:** SMTP-логин и пароль сервиса, который
      доступен с Selectel (шаг 3) → **строка `--smtp-url`**.
- [ ] **S3 для бэкапов** (шаг 4): бакет, сервисный пользователь, его S3-ключ
      (Access Key + Secret Key), эндпоинт → **4 значения `BACKUP_S3_*`**.
- [ ] **Алерты** (шаг 5): токен Telegram-бота и chat id и/или e-mail.
- [ ] **Ваш e-mail владельца платформы** (`--admin-email`): на него приходят
      коды входа в консоль платформы — включите в ящике двухфакторную защиту.
- [ ] **Ключ ИИ-чата** `AI_CHAT_API_KEY` (OpenRouter, ≈1 ₽ за вопрос на
      модели по умолчанию; без ключа страница «ИИ-ассистент» пишет «не настроен»).
- [ ] **Реквизиты продавца** `PLATFORM_SELLER_*` (ИП: название, ИНН, ОГРНИП,
      адрес, банк, БИК, счёт) — без них оплата клубов картой выключена (шаг 8).
- [ ] **Менеджер паролей**, куда ляжет `.env.production` после запуска.

Задавать руками не нужно: секреты, пароли баз, ключ шифрования бэкапов и пару
VAPID-ключей для уведомлений в браузере `bootstrap.sh` генерирует сам.

### Что понадобится и сколько стоит

| Что | Где | ≈ в месяц |
|---|---|---|
| Сервер 2 vCPU / 8 ГБ / 80 ГБ, Ubuntu 24.04 | Selectel «Облачный сервер» (линейка VDS временно недоступна) или Timeweb Cloud «Cloud MSK 80» | ≈ 4 100–4 850 ₽ у Selectel (Shared Line 4×20% / 8 / 80 — дешевле, обычная 2 / 8 / 80 — дороже) |
| S3 для бэкапов (дампы базы + зеркало видео, 20–60 ГБ) | Selectel S3 или Timeweb S3 (холодное/стандартное хранилище) | 50–200 ₽ |
| Почта для кодов входа (транзакционный SMTP) | почтовый сервис Selectel или другой, см. шаг 3 | 0–600 ₽ |
| Домен `.ru` | любой регистратор | ~20–80 ₽ (200–900 ₽ в год) |
| HTTPS-сертификаты, Telegram-алерты, мониторинг | Let's Encrypt, свой бот | 0 ₽ |
| **Итого** | | **≈ 4 200–5 700 ₽** у Selectel |

Цены — ориентир на ноябрь 2026 по публичным тарифам ([Timeweb S3](https://timeweb.cloud/services/s3-storage));
перед покупкой проверьте, входит ли в тариф публичный IPv4 и сколько стоит
исходящий трафик S3. Одной такой машины хватает на первые десятки клубов;
видео — главный потребитель диска и канала (см. «Видео и диск» ниже).

### 1. Сервер

- **Selectel:** Панель → Продукты → Облачные серверы → Создать сервер, образ
  Ubuntu 24.04 LTS, 2 vCPU / 8 ГБ / 80 ГБ (сетевой диск SSD/NVMe), публичный
  IPv4, добавьте свой SSH-ключ. **Timeweb Cloud:** Облачные серверы → Создать,
  Ubuntu 24.04, регион Москва, та же конфигурация, SSH-ключ.
- Запишите IP. Проверьте вход: `ssh root@<IP>`.

### 2. DNS

У регистратора домена (или в DNS-хостинге Selectel/Timeweb) создайте пять
A-записей на IP сервера, TTL 300–600:

| Имя | Тип | Значение | Зачем |
|---|---|---|---|
| `api` | A | `<IP>` | API для приложений и сайта |
| `admin` | A | `<IP>` | админка клубов и консоль платформы |
| `app` | A | `<IP>` | сайт: лендинг, страницы клубов, `/join`, `/legal` |
| `pwa` | A | `<IP>` | приложение в браузере (PWA) для учеников, родителей и тренеров |
| `s3` | A | `<IP>` | загрузка и просмотр видео (браузер ходит напрямую) |
| `@` | A | `<IP>` | голый домен: Caddy перенаправляет его (308) на `app.<домен>` |

Проверка: `dig +short api.<домен>` (и для остальных четырёх) показывает ваш IP.
Пока записи не разошлись, `bootstrap.sh` остановится на проверке DNS — так и
задумано: иначе Caddy потратит лимит Let's Encrypt на неудачные попытки.

### 3. Почта для кодов входа

Пароля в ClubSpace нет: вход — по коду на почту. Не доходит письмо — человек не
войдёт, поэтому нужен именно **транзакционный SMTP-сервис** с вашим доменом в
адресе отправителя, а не отправка с самого сервера (письма с IP VDS почти
гарантированно уйдут в спам, а 25-й порт провайдеры часто закрывают).

**Selectel закрывает исходящие порты 25, 465 и 587** ко всем внешним адресам
([документация](https://docs.selectel.ru/infrastructure/blocked-ports/)). Значит,
сервис с подключением только на этих портах (например, Unisender Go) с
сервера Selectel не работает. Варианты, от простого к сложному:

1. **Почтовый сервис Selectel** (Продукты → Почтовый сервис) — рекомендуемый.
   Создайте ресурс, добавьте домен и записи из его вкладки «Информация»: TXT
   с ключом владения на сам домен, DKIM — TXT `selcloud._domainkey`, SPF —
   `v=spf1 include:spf.mail.selcloud.ru ~all`, DMARC. Хост
   `smtp.mail.selcloud.ru`, порт **1127** (TLS) или 1126 (STARTTLS), логин и
   пароль — на той же вкладке:
   `smtps://<логин>:<пароль>@smtp.mail.selcloud.ru:1127`.
   Лимит по умолчанию — 20 писем за 5 минут на ресурс: на запуск хватит, но
   если в начале тренировки код запросят 30 человек разом, часть подождёт —
   заранее попросите поднять лимит тикетом.
2. **Другой транзакционный сервис с портом 2525** (например, SendPulse:
   `smtp://<логин>:<пароль>@smtp-pulse.com:2525`, шифрование включится через
   STARTTLS). Проверьте в документации сервиса, что порт 2525 есть.
3. **Разблокировка портов тикетом** в поддержку Selectel (типы и примеры
   писем, домен, объём в неделю). Не гарантирована и невозможна для
   VDS-линейки и для серверов с «прямым публичным IP».

`bootstrap.sh` проверяет, что порт из `--smtp-url` открыт с сервера, до
20-минутной сборки, и останавливается с подсказкой, если нет.

- В любом сервисе подтвердите домен — он выдаст DNS-записи. Добавьте все три вида:
  - **SPF** — TXT на `@`: `v=spf1 include:<значение от сервиса> ~all`
    (одна SPF-запись на домен: если уже есть — допишите `include:` в неё);
  - **DKIM** — TXT (или CNAME) с именем вида `<селектор>._domainkey`, значение
    даёт сервис;
  - **DMARC** — TXT на `_dmarc`: `v=DMARC1; p=none; rua=mailto:<ваш ящик>`;
    через пару недель без проблем в отчётах ужесточите до `p=quarantine`.
- Отправитель — `noreply@<домен>` (по умолчанию). Строка подключения:
  `smtps://` — шифрование сразу (порты 465, 1127), `smtp://` — STARTTLS
  (587, 1126, 2525). Спецсимволы в пароле — в URL-кодировке: `@` → `%40`,
  `:` → `%3A`, `/` → `%2F`, `#` → `%23`.
- После запуска отправьте себе код входа и посмотрите заголовки письма в Gmail /
  Яндексе: `spf=pass`, `dkim=pass`, `dmarc=pass`.

### 4. S3 для бэкапов

- **Selectel:** Продукты → S3 → создать бакет `clubspace-backups` (приватный,
  класс «холодное» подходит; тип адресации — Path-Style: бэкап обращается к
  бакету по пути `https://s3.ru-1.storage.selcloud.ru/clubspace-backups/…`), затем
  «Управление доступом» → сервисный пользователь с ролью на S3 и S3-ключ для
  него (Access Key + Secret Key показываются один раз — сразу в менеджер
  паролей). Эндпоинт для пула ru-1: `https://s3.ru-1.storage.selcloud.ru`,
  регион — `ru-1` (бэкап определяет его сам, вписывать не нужно); для другого
  пула — `s3.<пул>.storage.selcloud.ru`, список в
  [документации](https://docs.selectel.ru/s3/manage/domains/).
- **Timeweb Cloud:** S3-хранилище → создать бакет (приватный), ключи — на вкладке
  «Дашборд» бакета. Эндпоинт: `https://s3.twcstorage.ru`.
- Если провайдер позволяет — включите версионирование бакета: тогда даже
  удаление файлов с самого сервера (взлом, ошибка) можно откатить.
- Держите бэкапы у **другого** провайдера или хотя бы в другом проекте/регионе,
  чем сервер, — тогда блокировка аккаунта или авария в ДЦ не заберёт всё сразу.
- Видео самого приложения хранятся не здесь, а в MinIO на диске сервера;
  в этот бакет `backup-s3.sh` кладёт их зеркало.

### 5. Telegram-бот для алертов (2 минуты)

1. В Telegram: [@BotFather](https://t.me/BotFather) → `/newbot` → получите токен.
2. Напишите своему боту любое сообщение.
3. Откройте `https://api.telegram.org/bot<токен>/getUpdates` — в ответе
   `"chat":{"id":…}` это ваш chat id (для группы — добавьте бота в группу,
   id будет отрицательным).

Вместо Telegram или вместе с ним можно получать алерты на почту
(`ALERT_EMAIL`, через тот же SMTP).

### 6. Запуск

```bash
ssh root@<IP>
curl -fsSL https://raw.githubusercontent.com/ilyakislenko/clubspace/main/deploy/bootstrap.sh \
  | bash -s -- --domain <домен> --admin-email <ваш e-mail> \
               --smtp-url 'smtps://<логин>:<пароль>@smtp.mail.selcloud.ru:1127'
```

Скрипт (повторный запуск безопасен — он только доделывает недостающее):
ставит Docker, создаёт пользователя `clubspace`, включает firewall (открыты
только SSH, 80, 443), fail2ban и автоматические обновления безопасности,
добавляет swap 4 ГБ, клонирует код в `/opt/clubspace`, создаёт
`.env.production` со случайными стойкими секретами и VAPID-ключами,
проверяет, что SMTP доступен, и DNS, собирает пять образов по одному (первая
сборка на 2 vCPU — 40–60 минут, почти всё время — скачивание пакетов npm и
Alpine; сбой сети на этом шаге скрипт повторяет сам, а если и повтор не
удался — запустите ту же команду ещё раз, сборка продолжится с кеша) и
запускает стек с Caddy, который сам получает и продлевает HTTPS-сертификаты
для `api.`/`admin.`/`app.`/`pwa.`/`s3.`, и ставит таймеры: ночной бэкап,
проверку здоровья каждые 5 минут, ежемесячную проверку восстановления.

Если `docker pull` падает с ошибками доступа к Docker Hub — запустите ещё раз с
`--registry-mirror <адрес зеркала>` (например, `https://mirror.gcr.io` или
зеркало, которое даёт ваш провайдер).

Хотите сначала прогнать всё «вхолостую», не тратя лимит Let's Encrypt
(5 неудачных выпусков в час на имя)? Перед запуском создайте
`/opt/clubspace/.env.production` с одной строкой
`CADDY_GLOBAL_OPTIONS=acme_ca https://acme-staging-v02.api.letsencrypt.org/directory`:
сертификаты будут тестовые (браузер ругается), остальное — как в бою. Потом
очистите значение и выполните
`docker compose -f docker-compose.prod.yml --env-file .env.production up -d caddy`.

### 7. Бэкапы и алерты

Впишите в `/opt/clubspace/.env.production` (остальное там уже заполнено):

```bash
BACKUP_S3_ENDPOINT=https://s3.ru-1.storage.selcloud.ru   # или https://s3.twcstorage.ru
BACKUP_S3_ACCESS_KEY_ID=<ключ>
BACKUP_S3_SECRET_ACCESS_KEY=<секрет>
BACKUP_S3_BUCKET=clubspace-backups
MEDIA_BACKUP_LOCAL=false          # видео зеркалируются в S3, вторая копия на диске VDS не нужна
ALERT_TELEGRAM_BOT_TOKEN=<токен>
ALERT_TELEGRAM_CHAT_ID=<chat id>
ALERT_EMAIL=<ваш e-mail>          # необязательно
```

Затем:

```bash
cd /opt/clubspace
sudo ./deploy/healthcheck.sh --test-alert       # должно прийти сообщение
sudo ./deploy/backup-s3.sh                      # первый бэкап в S3
sudo ./deploy/restore.sh --check latest         # и сразу проверка, что он восстанавливается
docker compose -f docker-compose.prod.yml --env-file .env.production up -d media-backup
```

**Сохраните `.env.production` целиком в менеджер паролей** (`sudo cat
/opt/clubspace/.env.production`). Без `BACKUP_ENCRYPTION_KEY` бэкапы не
расшифровать никому, включая вас; без остальных секретов восстановленная база
не откроет зашифрованные поля.

### 8. Первый супер-админ и первый клуб

1. `https://admin.<домен>` → вход по `--admin-email` (`SUPER_ADMIN_EMAIL`), код
   придёт на почту. Этот адрес становится администратором платформы при
   каждом старте сервера. Консоль платформы откроется не сразу: сначала
   подключите приложение-аутентификатор в `/platform/security` и войдите снова
   — см. «Двухфакторная защита администратора платформы» ниже.
2. В `/platform` создайте клуб (название + e-mail владельца) или включите
   самостоятельную регистрацию клубов: `SELF_SERVE_SIGNUP_ENABLED=true` в
   `.env.production`, затем
   `docker compose -f docker-compose.prod.yml --env-file .env.production up -d`.
3. Реквизиты продавца. `bootstrap.sh` добавляет в `.env.production` ключи
   `PLATFORM_SELLER_NAME`, `_INN`, `_OGRNIP`, `_ADDRESS`, `_BANK_NAME`, `_BIK`,
   `_ACCOUNT` (и необязательные `_CORR_ACCOUNT`, `_EMAIL`, `_PHONE`) **пустыми**
   и напоминает о них при каждом запуске: пока обязательные не заполнены,
   оплата клубов картой и автоплатёж выключены, а `/legal/requisites` и оферта
   показывают «заполняется». Заполните и перезапустите сервер
   (`docker compose -f docker-compose.prod.yml --env-file .env.production up -d server`).
   Редакции оферты и поручения на обработку (`PLATFORM_OFFER_VERSION`,
   `PLATFORM_DPA_VERSION`, `PLATFORM_LEGAL_ACCEPT_GRACE_DAYS`) по умолчанию
   берутся из кода — задавайте их только при выпуске новой редакции; тексты —
   проекты для проверки юристом (`docs/legal/README.md`). Подробнее — разделы
   *Offer, DPA and seller requisites* и *Card payments* ниже. Для «Пробных»
   после выкладки клиента с редакцией поручения 2026-12-01 задайте
   `PLATFORM_DPA_VERSION=2026-12-01`: без неё ни один клуб не включит форму
   записи на пробное.
4. Демо-клуб для показов (необязательно, по умолчанию выключен). Чтобы
   показывать продукт на этом сервере, добавьте в `.env.production`
   `DEMO_MODE=true`, `DEMO_WORKSPACE_KEY=academy-demo` и
   `DEMO_LOGIN_CODE=<6 случайных цифр>` (`LC_ALL=C tr -dc 0-9 </dev/urandom | head -c6`),
   перезапустите сервер и нажмите в `/platform` «Сбросить демо». Сервер не
   стартует с другим ключом или угадываемым кодом; сброс трогает только
   сгенерированный демо-клуб. Аккаунты, сценарий показа и офлайн-вариант —
   [docs/demo.md](../docs/demo.md). Закончили показы — верните `DEMO_MODE=false`:
   демо-сессии на телефонах закончатся сами.
5. ИИ-ассистент в админке: впишите `AI_CHAT_API_KEY=<ключ OpenRouter>` в
   `.env.production` (модель и лимиты вопросов — `AI_CHAT_MODEL`,
   `AI_CHAT_MONTHLY_QUESTIONS`, `AI_CHAT_TRIAL_MONTHLY_QUESTIONS`, по умолчанию
   `openai/gpt-4.1-mini`, 300 и 30) и перезапустите сервер
   (`docker compose -f docker-compose.prod.yml --env-file .env.production up -d server`).

#### Двухфакторная защита администратора платформы

С `PLATFORM_ADMIN_MFA_REQUIRED=true` (по умолчанию в production) права админа
платформы — консоль `/platform` и доступ в любой клуб — есть только у сессии,
вошедшей с кодом из письма **и** кодом из приложения-аутентификатора (Google
Authenticator, Яндекс Ключ и т. п.). Без него админ платформы — обычный
пользователь, а `/platform` предлагает подключить приложение:

1. Войдите по коду из письма, откройте `/platform/security` → «Подключить
   приложение», отсканируйте QR-код и введите код из приложения.
2. «Выйти и войти снова»: после кода из письма вход попросит код из
   приложения — в админке, мобильном приложении и веб-приложении ученика.
   Каждый код из приложения принимается один раз. Неверные коды из приложения
   считаются в ту же блокировку, что и неверные коды из письма.

Заменить подключённое приложение из админки нельзя (иначе его забрал бы любой,
кто завладел сессией). Резервных кодов нет. **Телефон потерян** — сбросьте
приложение на сервере и завершите все сессии аккаунта (замените адрес):

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production exec -T postgres \
  sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
BEGIN;
DELETE FROM "TfaPermission" WHERE "methodId" IN
  (SELECT m.id FROM "TfaMethod" m JOIN "User" u ON u.id = m."userId" WHERE u.email = 'admin@example.com');
DELETE FROM "TfaMethod" WHERE "userId" = (SELECT id FROM "User" WHERE email = 'admin@example.com');
UPDATE "RefreshToken" SET "isRevoked" = true WHERE "userId" = (SELECT id FROM "User" WHERE email = 'admin@example.com');
UPDATE "User" SET "sessionVersion" = "sessionVersion" + 1 WHERE email = 'admin@example.com';
COMMIT;
SQL
```

Затем войдите по коду из письма и подключите новое приложение (шаг 1). Если
сервер недоступен из админки совсем, временно `PLATFORM_ADMIN_MFA_REQUIRED=false`
в `.env.production` и перезапуск сервера — только на время восстановления.

### 9. Приложение: браузер (PWA), Android, iOS, пуши

- **PWA уже работает** на `https://pwa.<домен>`: то же приложение, что на
  телефонах, в браузере, ставится на экран «Домой». Эту ссылку (или QR клуба —
  он ведёт на `app.<домен>/join/<код>` с кнопкой «Открыть в браузере») можно
  раздавать ученикам, родителям и тренерам сразу, без магазинов.
- **Уведомления в браузере (Web Push)** включены: `bootstrap.sh` один раз
  сгенерировал пару VAPID-ключей (`WEB_PUSH_VAPID_PUBLIC_KEY`,
  `WEB_PUSH_VAPID_PRIVATE_KEY`) и `WEB_PUSH_SUBJECT=mailto:<--admin-email>`.
  Ключи не меняйте: новая пара отключает все подписки браузеров. Включаются
  участником в «Настройки → Уведомления» или баннером на главной; на iPhone —
  только из PWA, добавленной на экран «Домой» (iOS 16.4+). Серверу нужен
  исходящий HTTPS к `fcm.googleapis.com`, `*.push.services.mozilla.com`,
  `*.push.apple.com` — у Selectel он открыт (закрыты только почтовые порты),
  проверка: `curl -sI https://fcm.googleapis.com | head -1` на сервере.
- Приложение для Android/iOS одно для всех клубов; направьте его на ваш сервер:
  `./scripts/set-mobile-target.sh --domain <домен> --support-email <e-mail>`,
  затем сборка через EAS — см. *Your club, and the first students*.
- **Пуши в приложении** не настраиваются в `.env.production`: сервер шлёт через
  Expo, а Android-сборке нужен FCM-ключ (Firebase → `google-services.json`),
  загруженный в EAS-проект; для iOS — APNs-ключ в EAS. Без них приложение
  работает, но уведомления не приходят. Подробно — [docs/store-distribution.md](../docs/store-distribution.md).
- **Исправления без магазина (OTA).** Правка JS после показа доходит до
  установленных приложений за один-два перезапуска:
  `cd apps/mobile && npm run update:ota -- production "что исправлено"`
  (нужны `eas login`, `EAS_PROJECT_ID` и локальная копия `google-services.json`
  в `GOOGLE_SERVICES_FILE`). Что так можно выпустить, а что
  требует сборки, и как откатить — [docs/store-distribution.md, раздел 11](../docs/store-distribution.md#11-ota-обновления-eas-update).

### 10. Проверка «всё работает»

- [ ] `https://admin.<домен>` открывается с замком, вход по коду работает
- [ ] `curl -s https://api.<домен>/readyz` → `"status":"ok"`
- [ ] `https://pwa.<домен>` открывается, вход по коду работает
- [ ] тестовое сообщение пришло в Telegram/почту
- [ ] `sudo ./deploy/restore.sh --list` показывает копию в `daily/`
- [ ] загрузили видео в админке и посмотрели его с телефона
- [ ] `.env.production` лежит в менеджере паролей

### Жизнь после запуска

| Что | Как |
|---|---|
| Обновить | `sudo /opt/clubspace/deploy/update.sh` — бэкап → сборка → нужные миграции → переключение → проверка; при сбое сам откатывается и пишет в Telegram |
| Бэкап | каждую ночь в 03:30 (`systemctl list-timers 'clubspace-*'`); 7 ежедневных, 4 еженедельных, 6 ежемесячных копий |
| Проверка восстановления | 2-го числа каждого месяца, отчёт приходит алертом |
| Восстановить базу | `sudo ./deploy/restore.sh --list`, затем `--to-production <копия> --yes` |
| Алерты | сайт недоступен, `/readyz` не ok (в т. ч. сломалась почта), контейнер упал, диск > 85 %, бэкапу > 30 ч, сертификат истекает < 14 дн. |
| Логи | `cd /opt/clubspace && docker compose -f docker-compose.prod.yml --env-file .env.production logs -f server` |
| Перезагрузка после обновления ядра | если есть `/var/run/reboot-required` — `sudo reboot` в тихий час; стек поднимется сам |

**Видео и диск.** Видео хранятся в MinIO на диске VDS. После установки занято
~35 ГБ: система, образы (~7 ГБ) и кеш сборки Docker (~20–25 ГБ — он ускоряет
обновления, `update.sh` чистит записи старше недели; освободить сразу:
`docker builder prune -f`). Под видео на 80 ГБ остаётся ~40 ГБ; алерт по диску
сработает на 85 %. Когда видео станет больше — увеличьте диск у провайдера
(без переустановки) или возьмите тариф крупнее.

**Безопасность входа на сервер.** Firewall и fail2ban включены. Когда вход по
SSH-ключу проверен, отключите вход по паролю: `PasswordAuthentication no` в
`/etc/ssh/sshd_config`, затем `sudo systemctl reload ssh`.

## Prerequisites

- A host with Docker Engine 24+ and the Compose v2 plugin
  (`curl -fsSL https://get.docker.com | sh`). Ubuntu 22.04+ / Debian 12+.
- **Ports 80 and 443** either free for the bundled Caddy, or already owned by a
  reverse proxy you keep (nginx-proxy-manager, Traefik, nginx) — see *Behind an
  existing reverse proxy* below. `deploy/init.sh` detects which and picks the
  matching mode.
- **A public IPv4 that reaches this host on ports 80 and 443.** On a home
  connection, verify all three before going further:
  - the address in the router's WAN status equals `curl -s ifconfig.me`
    (if it does not, the ISP has you behind CGNAT and port forwarding cannot
    work — you need a tunnel or a small VPS in front);
  - ports 80 and 443 are forwarded to this host
    (`ufw allow 80,443/tcp && ufw allow 443/udp`);
  - port 80 is not blocked upstream. Caddy proves domain ownership over HTTP-01
    on port 80; if the ISP blocks it, no certificate is ever issued.
- **Five A-records, all pointing at this host, all resolving before first start:**

  | Record | Serves | Why it cannot be skipped |
  |---|---|---|
  | `api.<domain>` | the NestJS API | every client call |
  | `admin.<domain>` | the admin panel | where you run the club |
  | `app.<domain>` | the public site: landing, `/join/<code>` links, legal pages | join links, privacy policy and account deletion the apps link to |
  | `pwa.<domain>` | the member app in the browser (the Expo app exported as a PWA) | members without the APK; browser push notifications |
  | `s3.<domain>` | object storage | uploads and video segments go **directly** here on presigned URLs; the API never proxies them |
  | `<domain>` (apex) | 308 redirect to `app.<domain>` | people type the bare domain; without the record Caddy keeps retrying its certificate |

  Caddy requests a certificate per hostname at startup. A record that does not
  resolve yet means that one site stays down while the others work — and failed
  validations count against Let's Encrypt's rate limit, so premature starts are
  not free. `deploy/init.sh` checks all five for you before touching Docker.
  On a rehearsal box with no public DNS, `CADDY_GLOBAL_OPTIONS=local_certs` in
  `.env.production` makes Caddy issue from its own CA instead (and
  `acme_ca https://acme-staging-v02.api.letsencrypt.org/directory` is a dry run
  against Let's Encrypt staging that spends no production rate limit).
- A working outbound SMTP relay — see *Email* below. Not optional.

**A note on home uplink.** Students stream video from this box. A 720p viewer
costs ~2.5 Mbit/s, so a 30 Mbit/s uplink carries roughly eight at once. If yours
is slower or the group grows, move MinIO to a small VPS — no code changes, only
the `s3.` record, the two `S3_INTERNAL_URL` lines in `docker-compose.prod.yml`
(point them at the VPS) and a data copy. Also enable SQM / fq_codel on the router if it
offers it: without it, one person watching video adds seconds of latency to
everything else in the house.

## Email

Sign-in is an emailed OTP; `/readyz` fails when the transport is unusable.
Sending directly from a residential IP will land in spam, so use a relay
(Resend, Postmark, Brevo, Yandex 360 — any of them). Set `SMTP_URL` and
`SMTP_NO_REPLY_EMAIL`, and add SPF, DKIM and DMARC records for the domain,
or Gmail will quietly bin the codes.

**Selectel blocks outbound 25, 465 and 587** to every external address
([docs](https://docs.selectel.ru/infrastructure/blocked-ports/)), and a ticket
does not lift it for cloud servers with a direct public IP. Use a relay on
another port: Selectel's own mail service (`smtp.mail.selcloud.ru`, 1127 TLS
or 1126 STARTTLS, 20 messages per 5 minutes on the base plan) or SendPulse on
2525. Relays that only listen on 25/465/587 (Unisender Go, most others) cannot
be reached. `bootstrap.sh` opens a TCP connection to the `SMTP_URL` host and
port before the long first build and stops with this hint when it fails.

## First-time bring-up

```bash
git clone https://github.com/<org>/clubspace.git
cd clubspace

./deploy/init.sh \
  --domain your-domain.com \
  --admin-email you@example.com \
  --smtp-url 'smtps://user:pass@smtp.provider.com:465'
```

That checks DNS, generates every secret, writes `.env.production` with mode
0600, builds and starts the stack, waits until `/readyz` reports ok, and prints
a suggested key for your first club.

Useful flags: `--club-key <key>` to choose that suggested key yourself (default:
the domain's first label), `--skip-dns` when the host is not publicly reachable
yet, `--dry-run` to see the generated env file without writing anything.

Re-running is refused once `.env.production` exists. Those secrets sign the live
sessions and encrypt stored data, so regenerating them would sign everyone out
of a working install. `--force` overrides, and is almost never what you want.

### Exposing only this stack, on a host that runs other things

A home server usually already serves a few private things — photos, dashboards,
automation — behind a reverse proxy on 80/443. Opening those ports on the router
would put **all of it** on the internet, which is rarely what anyone wants.

Give this stack its own Caddy on different host ports and let the router decide
what the outside world reaches:

```bash
./deploy/init.sh --domain your-domain.com --caddy-ports 8080:8443 ...
```

Then forward, on the router, external `80 -> 8080` and `443 -> 8443`. The result:

- the internet reaches this stack and nothing else — the existing proxy keeps
  listening on 80/443, but the router never hands it a packet from outside;
- public URLs stay clean, with no port in them, because the translation happens
  at the router;
- certificates still issue, since ACME HTTP-01 arrives on external 80.

Note that verifying from the server itself may fail even when everything works:
many home routers will not send a machine's own traffic back in through the
public address. Check from elsewhere — a phone on mobile data is enough.

### When the ISP blocks 443

Residential connections often drop inbound 80 and 443 while passing everything
else. Check before assuming the worst — and check from somewhere that is not
your own network, since a VPN or a router that does not hairpin will lie to you.
`https://check-host.net/check-tcp?host=<ip>:443` probes from several countries.
Read the answers carefully: *connection refused* means the packets arrive and
nothing is listening, which is good news; *timed out* means they are dropped.

If a high port answers and 443 does not, serve on the high port:

```bash
./deploy/init.sh --domain your-domain.com --public-port 8443 ...
```

Two things follow from that, both mandatory:

- **Certificates must come from the DNS challenge.** ACME HTTP-01 needs port 80,
  which is exactly what is blocked. nginx-proxy-manager and Caddy both support
  DNS challenges, DuckDNS included.
- **The port is baked into the app build**: pass `--public-port` to
  `scripts/set-mobile-target.sh` as well, or the APK will call the wrong origin.

Once the ISP opens 443, drop `--public-port`, rebuild the web images and the
APK, and the URLs go back to normal.

### Behind an existing reverse proxy

If the host already serves other things on 80/443, the bundled Caddy cannot bind
them. `init.sh` notices and switches to overlay mode automatically
(`--behind-proxy` forces it, `--with-caddy` forces the other way). The overlay
joins your proxy's Docker network — `shared-net` by default, override with
`PROXY_NETWORK=<name>` — and publishes no host ports at all, so nothing of this
stack is exposed on the LAN.

Add five proxy hosts, all plain HTTP; your proxy terminates TLS:

| Hostname | Target |
|---|---|
| `api.<domain>` | `http://clubspace-api:3000` |
| `admin.<domain>` | `http://clubspace-admin:3000` |
| `app.<domain>` | `http://clubspace-app:3000` |
| `pwa.<domain>` | `http://clubspace-pwa:8080` |
| `s3.<domain>` | `http://clubspace-s3:9000` |

**On the `s3.` host, lift the upload limit and pass on only what browsers
send.** nginx caps request bodies by default, and video uploads go through this
host — a large file is cut off mid-flight with no useful error. Browsers and
phones only ever GET/HEAD objects, PUT an object (the presigned upload — one
PUT, or one per part of a large video, see *Video uploads* under Caveats) and
send the CORS preflight; MinIO's admin API under `/minio/`, bucket listings,
DELETE and POST have no business on the public name (the server and the worker
reach MinIO directly on the internal network). In nginx-proxy-manager's
*Advanced* box, with the default bucket name `clubspace`:

```
client_max_body_size 0;
proxy_request_buffering off;
location ~ ^/clubspace/.+ {
    limit_except GET HEAD PUT OPTIONS { deny all; }
    proxy_set_header Host $http_host;   # signatures cover the Host header
    proxy_pass http://clubspace-s3:9000;
}
location / { return 403; }
```

The bundled Caddy applies the same rule (`deploy/Caddyfile`).

Running the compose commands yourself in this mode means passing both files:

```bash
docker compose -f docker-compose.prod.yml -f docker-compose.proxy.yml \
  --env-file .env.production up -d
```

<details>
<summary>Doing it by hand instead</summary>

```bash
cp .env.production.example .env.production
# Fill in DOMAIN, ACME_EMAIL, the passwords and secrets, SUPER_ADMIN_EMAIL and SMTP_URL.
# Generate secrets with: openssl rand -hex 64  (32 for ENCRYPTION_SECRET)
docker compose -f docker-compose.prod.yml --profile caddy \
  --env-file .env.production up -d --build
docker compose -f docker-compose.prod.yml --env-file .env.production logs -f server
```

Everything hostname-shaped — `ROOT_URL`, the JWT issuer and audience,
`CORS_ORIGINS`, the API URL baked into the web bundles and the S3 endpoint — is
derived from `DOMAIN` in `docker-compose.prod.yml`. Setting those in the env
file has no effect.

The admin panel keeps its session in an HttpOnly, `Secure`, `SameSite=Lax`
cookie set by the API (`cs_refresh`, scoped to `/refresh-token` and
`/sign-out`); the access token lives only in the tab's memory. That needs the
admin and the API on the same site — `admin.${DOMAIN}` and `api.${DOMAIN}`, as
the compose file sets them — over HTTPS, with the admin origin in
`CORS_ORIGINS`. The API uses the cookie only for requests whose `Origin` is
the origin of `ADMIN_URL` (compose sets it; in dev `.env` has
`http://localhost:4200`), so scripts on `app.` / `pwa.` can't spend it. Ending
every admin session server-side is the usual `RefreshToken` revoke (§8); the
cookies left in browsers then fail to refresh.

The server refuses to start if `JWT_SECRET` or `PLAYBACK_TOKEN_SECRET` is under
32 characters or if the two are equal — deliberately, since a weak or shared
signing secret silently accepts forged tokens and playback URLs.

There is no admin password to set anywhere. Sign-in is OTP-only.
</details>

## Content-Security-Policy

Every page of `admin.`, `app.` and `pwa.` carries a `Content-Security-Policy`
header. Nothing to configure for the standard stack — the origins it allows are
derived from `DOMAIN` / `PUBLIC_PORT_SUFFIX` like every other URL.

| | Where it is set | Scripts | Talks to |
|---|---|---|---|
| `admin.` | `apps/admin/src/proxy.ts` (per request) | `'self'` + a fresh nonce + `'strict-dynamic'` | `api.` (HTTPS + WebSocket), `s3.`, the Sentry ingest when `NEXT_PUBLIC_SENTRY_DSN` is set |
| `app.` | `apps/client/src/proxy.ts` (per request) | same | same, plus `mc.yandex.ru` only while `YANDEX_METRIKA_ID` is set |
| `pwa.` | `deploy/pwa.Caddyfile` (static) | `'self'` only — the shell has no inline script | `api.` (HTTPS + WebSocket), `s3.` |

All three also send `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`
and `frame-ancestors 'none'` (no site can frame them). Images are `'self'`,
`data:`, `blob:` and storage; video is `blob:` (hls.js), the API (HLS
playlists) and storage (segments). Styles allow `'unsafe-inline'`: React style
props, react-native-web and the player set inline styles, and a style cannot
run code.

Where each origin comes from:

- **API and Sentry** — `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_SENTRY_DSN`, baked
  into the admin and app images at build (so is `EXPO_PUBLIC_API_URL` for the
  PWA). Changing them means a rebuild, as before.
- **Storage** — runtime: `S3_UPLOAD_BUCKET_URL` (and `S3_ACCELERATE_URL` when
  set) for `admin`/`client`, `PWA_*_ORIGIN` for `pwa`, all set in
  `docker-compose.prod.yml`. A restart applies a change. For the PWA,
  `S3_ACCELERATE_URL` must be a bare origin (`https://cdn.example.ru`, no path)
  — Caddy pastes it into the policy as-is.
- **Yandex Metrika** — `YANDEX_METRIKA_ID` on `client`, read per request.

**Trade-offs.** A nonce has to be fresh per response, so every admin and app
page now renders per request — nothing is prerendered at build. On `app.` the
landing, join and club pages already did; the legal pages and sign-in are the
ones that changed, and the legal texts' API call still comes from Next's data
cache. Admin pages were prerendered shells that fetch everything in the
browser; each hit now costs a small server render. Metrika still counts
visits, clicks and links, but its in-page click map viewer (which frames the
site from `metrika.yandex.ru`) is refused by `frame-ancestors 'none'`; use the
reports instead.

**Something blocked?** The browser console names the directive and the URL
(`Refused to load … because it violates the following Content Security Policy
directive: "connect-src …"`). The usual cause is an address that differs from
the one the policy was built from — for example a server whose `ROOT_URL` is
not `NEXT_PUBLIC_API_URL`, or a CDN in front of storage that is not in
`S3_ACCELERATE_URL`. Fix the address rather than widening the policy.

**`ROOT_URL` and `NEXT_PUBLIC_API_URL` must name the same origin.** The server
hands out HLS playlist URLs under its `ROOT_URL` (runtime), the admin and app
allow media only from the API address baked into their bundle at build. If
they differ, video preview silently fails in the browser while every container
looks healthy. Compose derives both from `DOMAIN` / `PUBLIC_PORT_SUFFIX`, so
never set either one on its own; the way to get them apart is to change
`DOMAIN` and restart without rebuilding `admin` and `client`. Two checks catch
it (`check_api_origin` in `deploy/lib/common.sh`: the server container's
`ROOT_URL` against the `media-src` the running `admin` and `client` send):
`update.sh` rolls the update back on a mismatch (a web app that does not answer
after three tries is only reported — the container checks cover a crash), and
`healthcheck.sh` alerts (`api-origin`) within five minutes of a manual `up`. The
message names both addresses and the fix: `docker compose -f
docker-compose.prod.yml --env-file .env.production up -d --build admin client`.

## Verify

```bash
# Liveness — the process is up.
curl -sf https://api.<domain>/healthz && echo OK

# Readiness — db, redis, smtp and the video worker are all usable. Check this
# after every deploy: a broken SMTP config locks everyone out while the app
# looks perfectly healthy.
curl -s https://api.<domain>/readyz | tee /dev/stderr | grep -q '"status":"ok"' \
  && echo READY || echo 'NOT READY — see checks above'

# Storage is published and the bucket policy is right. The first must NOT be
# 200 (private), the second must not be 403 (thumbnails are read anonymously).
curl -s -o /dev/null -w 'hls: %{http_code}\n' https://s3.<domain>/clubspace/hls/probe
curl -s -o /dev/null -w 'thumbnails: %{http_code}\n' https://s3.<domain>/clubspace/thumbnails/probe

# The public storage name refuses everything browsers never send. Both must
# be 403 with an EMPTY body (the proxy's refusal, not MinIO's XML error).
curl -s -w ' admin: %{http_code}\n' https://s3.<domain>/minio/admin/v3/info
curl -s -X DELETE -w ' delete: %{http_code}\n' https://s3.<domain>/clubspace/thumbnails/probe

# Each web name sends its Content-Security-Policy (see above).
for h in admin app pwa; do
  curl -sI https://$h.<domain>/ | grep -qi '^content-security-policy:' \
    && echo "$h: csp" || echo "$h: NO CSP"
done

# The bucket bootstrap ran and created both service accounts.
docker compose -f docker-compose.prod.yml --env-file .env.production logs minio-init
```

A `403` on the `thumbnails/` probe, or no `service account clubspace-server`
/ `clubspace-worker` lines in the log, means `minio-init` did not finish —
rerun it with
`docker compose -f docker-compose.prod.yml --env-file .env.production up minio-init`.

## Your club, and the first students

1. **Sign in to the admin panel** at `https://admin.<domain>` with
   `SUPER_ADMIN_EMAIL`. The code arrives by email — there is no password. With
   `PLATFORM_ADMIN_MFA_REQUIRED=true` (the production default) the platform
   console opens only for a sign-in that also gives an authenticator-app code:
   set the app up at `/platform/security`, then sign out and in again. Lost
   phone: see «Двухфакторная защита администратора платформы» above.
2. **Create the club** in the platform console at `/platform`: name plus owner
   email. The club gets a key (a Cyrillic name is transliterated — "Академия
   БЖЖ" becomes `akademiya_bzhzh`) and a join code.
3. **Point the app at your server**, on the machine that builds the APK:

   ```bash
   ./scripts/set-mobile-target.sh --domain <domain> --support-email <email>
   ```

   The app is the neutral «ClubSpace» club picker: no club is baked into it.
   Students sign in and join by the club's code, its link or its QR code (admin:
   Участники → «Пригласить учеников»), or you invite them by e-mail. A club that
   wants its own branded app publishes it from its own developer account — see
   [docs/store-distribution.md](../docs/store-distribution.md).

   `--support-email` and the `app.<domain>` web URL it derives are what the
   app's Support, Privacy, Terms and account-deletion links point at. Release
   builds (`production`, `store`) refuse to start if any of these are still
   placeholders.

4. **Build and hand out the APK:**

   ```bash
   cd apps/mobile
   npx eas build --profile production --platform android
   ```

   EAS generates a signing keystore on the first build. **Save it**
   (`npx eas credentials`). Lose it and no future build can install over the one
   your students already have — they would have to delete the app first.

   For Google Play use the `store` profile instead. The two profiles in
   `apps/mobile/eas.json` differ only in the artifact: `production` is an APK for
   hand distribution (a file you give students), `store` is an AAB for Play,
   which rejects APKs. `store` extends `production`, so both share the same env
   (API URL, web URL, support email) that `set-mobile-target.sh` wrote.
   (eas.json is strict JSON-schema: it cannot carry comments, so this is where
   that is written down.) Push notifications and OTA updates additionally need
   `EAS_PROJECT_ID` (push on Android also `GOOGLE_SERVICES_FILE`) — see
   [docs/store-distribution.md](../docs/store-distribution.md). Both profiles
   share the `production` update channel: one `npm run update:ota -- production
   "<message>"` reaches the APK and the Play build.

   ```bash
   npx eas build --profile store --platform android
   npx eas submit --profile store --platform android
   ```

   Two Play-specific rules:

   - **The first upload must be done by hand** in the Play Console; `eas submit`
     only works for an app that already exists there.
   - **Students who sideloaded the APK can upgrade from Play only if both are
     signed with the same key.** When you create the app in Play, choose "use my
     own key" and upload the EAS keystore (`npx eas credentials`) as the app
     signing key. Let Play generate its own and the sideloaded installs can no
     longer be updated over it.

   Students need "install from unknown sources" enabled for whatever app opens
   the file. Play Protect will warn about an unknown developer; that is expected
   for a hand-distributed build.

5. **Two ways in for the first group** — pick either:

   - **They sign themselves up.** Each opens the app, enters their email, gets a
     code. This creates an `INVITED` membership in your club, which shows up in
     the admin under *Пользователи* → «Ожидают одобрения». Press «Принять» and
     they become full members. Best when you want to confirm each person.
   - **You add them first.** In the admin, import a list of emails. Each becomes
     an `ACTIVE` member immediately, and they just sign in. Faster for a known
     group, and nobody waits on your approval. Importing an email that already
     has a pending membership promotes it, so the two paths mix safely.

6. **Upload a video and watch it back on a phone** before telling anyone the app
   is ready. This is the only check that exercises the whole chain at once:
   presigned upload to storage → worker transcode → manifest proxy → segment
   playback. If the `s3.` record or the bucket policy is wrong, this is where you
   find out, not the students.

## Known gaps at first install

- **Push notifications do not arrive.** The server sends through Expo's push
  service, but an Android build needs FCM credentials uploaded to your EAS
  project first. Without them the app registers no token and fails silently by
  design — nothing crashes, notifications simply never appear.
- **Video is capped at 720p.** The HLS ladder deliberately omits a 1080p rung so
  a home uplink can serve several viewers at once. Restore it in
  `apps/video-worker/src/main.ts` when egress no longer rides that link.
- **Uploads are vetted before transcoding.** The worker probes every file and
  accepts only MP4/MOV and MKV/WebM containers with a video track, up to
  `MAX_VIDEO_UPLOAD_MB` (at most 5120) and
  `MAX_VIDEO_DURATION_MINUTES` (240). Anything else fails at once with a reason
  the coach sees next to the video, instead of after three retries. Failed
  transcode jobs stay in Redis for 7 days for inspection.

## Updates

```bash
sudo ./deploy/update.sh            # or --ref <tag>; --help for the rest
```

It fast-forwards the checkout, adds settings the template gained to
`.env.production` (never changing existing values), builds the five app images
one at a time while the old containers keep serving, takes an encrypted backup
to S3, runs the one-off data migrations from `apps/server/scripts/` **only when
the database still has the shape they migrate from** (detected per script —
e.g. `WorkspaceBilling.planId` still present), runs `prisma db push` with the
new image, switches containers and smoke-checks: server healthy and `/healthz`
inside the container, worker and web apps running without restarts, and the
web apps' policy allowing the server's `ROOT_URL` (see Content-Security-Policy). Any
failure puts the previous images and checkout back and alerts; success alerts
too. Downtime is the seconds each container takes to restart (longer when a
data migration has to stop the apps first).

By hand, the equivalent is:

```bash
git pull
./deploy/backup-now.sh        # fresh verified dump first; stops here if it fails
docker compose -f docker-compose.prod.yml --env-file .env.production build server video-worker admin client pwa
docker compose -f docker-compose.prod.yml --env-file .env.production up -d
docker image prune -f
```

Rebuild all five app images together. The worker reads the same schema as the
server, and the admin/client bundles speak the same API — an admin left on the
old image is sending requests the new server was written for.

**Upgrading an install from before storage service accounts.** The server and
the worker no longer use MinIO's root keys: `minio-init` creates an account for
each, and compose refuses to start until their secrets exist. Before the
`up -d` above, append to `.env.production`:

```bash
cat >> .env.production <<EOF
S3_SERVER_ACCESS_KEY_ID=clubspace-server
S3_SERVER_SECRET_ACCESS_KEY=$(openssl rand -hex 32)
S3_WORKER_ACCESS_KEY_ID=clubspace-worker
S3_WORKER_SECRET_ACCESS_KEY=$(openssl rand -hex 32)
EOF
```

`up -d` then runs `minio-init` before the apps start. Also lower
`MAX_VIDEO_UPLOAD_MB` to `5120` or less if it is higher: an upload whose size
the client does not declare is a single S3 PUT, which tops out at 5 GiB, and
the server and worker now refuse to boot above that rather than fail such an
upload at the very end.

`update.sh` takes its own encrypted backup to S3 first (`backup-s3.sh`). By
hand, `./deploy/backup-now.sh` takes a fresh verified local dump instead — `up
-d` does not restart an unchanged `db-backup` container, so without it an update
runs on yesterday's dump. In reverse-proxy mode pass the compose files it should
use: `COMPOSE="docker compose -f docker-compose.prod.yml -f docker-compose.proxy.yml --env-file .env.production" ./deploy/backup-now.sh`.

The server runs `prisma db push` at startup, so an **additive** schema change
(new table, new column with a default) applies on the next `up -d`. A change
that would **drop** data is refused instead — see below.

`NEXT_PUBLIC_API_URL` is baked into the web bundles at build time, so rebuild
the `admin` and `client` images whenever the domain changes:
`docker compose -f docker-compose.prod.yml --env-file .env.production build admin client`.

The same applies to the contact details on the public `/legal/*` pages
(`https://app.<domain>/legal/privacy`, `/legal/terms`, `/legal/delete-account`).
`init.sh` writes them to `.env.production` — `--support-email` (defaults to
`--admin-email`), `--legal-operator` (name of the data operator) and
`--legal-address` (optional) — and the client image bakes them in as
`NEXT_PUBLIC_SUPPORT_EMAIL` / `NEXT_PUBLIC_LEGAL_OPERATOR` /
`NEXT_PUBLIC_LEGAL_ADDRESS`. Rebuild `client` after changing them. When unset,
the pages fall back to the default operator in `apps/client/src/shared/lib/legal.ts`.
`CONSENT_VERSION` (default `2026-11-01`) is the edition of the personal-data
consent: compose passes it to the server and bakes it into `/legal/consent`;
bumping it (and rebuilding `client`) makes every user re-accept in the apps.

The ИИ-ассистент endpoint `https://api.<domain>/mcp` (docs/mcp.md) needs no
setup: `update.sh` pushes its two new tables, Caddy already proxies it.
`AI_MCP_RATE_LIMIT_PER_MINUTE` (default 60) caps requests per club token.

### Join links, club pages and app links on `app.<domain>`

`app.<domain>` (the `client` service) now answers every link the server hands
out:

- `/` — the public landing for clubs: what ClubSpace does, prices and a
  calculator read from the server's billing config (`GET /public/pricing`,
  `POST /public/pricing/quote` — the same `PLATFORM_PLANS`, `PLATFORM_MODULES`,
  `PLATFORM_ANNUAL_DISCOUNT_PERCENT`, `PLATFORM_SETUP_FEE`, `PLATFORM_TRIAL_DAYS`
  every club is billed by; a change shows up within five minutes of the server
  restart), FAQ and the «Показать демо» form. Demo requests land in the platform
  console («Заявки на демо») and are mailed to `SUPER_ADMIN_EMAIL`; the form is
  limited to 5 requests an hour per address. «Попробовать» leads to
  `<ADMIN_URL>/sign-up` when `SELF_SERVE_SIGNUP_ENABLED=true`, otherwise to the
  demo form. A signed-in student opening `/` is sent on to `/courses`.
  `robots.txt` lets crawlers index `/`; `sitemap.xml` lists the public pages.
- `/join/<code>` — the target of invite e-mails, the owner welcome e-mail and
  the QR poster. It previews the club (name, logo, city, gyms, weekly schedule,
  «О клубе» contacts), opens the app via `clubspace://join/<code>`, offers the
  store buttons (on Android «Скачать для Android» from `ANDROID_APK_URL` when
  the app is in no store) and «Открыть в браузере», and shows the code for
  manual entry.
  An unknown or rotated code gets a friendly «Приглашение не найдено» (404).
- `/video/<id>` (optionally `?startAt=&loopEndAt=`) — where the app's
  «Поделиться» and «Поделиться моментом» links land. No lesson data (it needs
  sign-in): Android and an iPhone with an App Store link get «Открыть в
  приложении» (`clubspace://video/<id>…`), «Открыть в браузере» and the
  install button; an iPhone without one, iPad and computers go straight to
  `${PWA_URL}/video/<id>…`.
- `/c/<slug>` and `/clubs` — the public page and the catalog of clubs that
  enabled «Показывать клуб в каталоге» in the admin («Настройки → Профиль клуба»).
  Unlisted clubs answer 404 there and never appear in search.
- `/download` — «Скачать приложение»: per platform, the store buttons; without
  them, «Скачать для Android» (`ANDROID_APK_URL`) on Android, and otherwise
  the steps to add the web app (`PWA_URL`) to the home screen — on Android
  without an APK, on iPhone without `APP_STORE_URL`. On a computer it also
  shows a QR code of its own address (`SITE_URL/download`) to open it on a
  phone. With no link configured it says so instead.
- `/help` — «Видеоинструкции»: the task guides grouped by role, each a video
  with its poster and length, from `${GUIDES_BASE_URL}/guides.json` (fetched
  per request; recording and publishing: `docs/guides.md`). Without
  `GUIDES_BASE_URL`, or while the manifest is unreachable, a short notice.
- `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json`
  — Universal Links / App Links for `/join/*` and `/video/*`, `application/json`, 404 until
  configured.

These read the **client container's runtime environment** (no rebuild:
`docker compose -f docker-compose.prod.yml --env-file .env.production up -d client`
recreates the container with the new values; a plain `restart` keeps the old
ones). Set them in `.env.production`; unset means the button or file is left
out:

| Variable | Used for |
|---|---|
| `APP_STORE_URL`, `PLAY_STORE_URL`, `RUSTORE_URL` | store buttons on `/join` and `/download` (the server also puts them in e-mails) |
| `ANDROID_APK_URL` | direct `.apk` link, «Скачать для Android» on `/download` and `/join` while neither Play nor RuStore is set |
| `PWA_URL` | «Открыть в браузере»: opens `${PWA_URL}/join/<code>` (and `${PWA_URL}/video/<id>` from `/video/<id>`) in the installable web app; the home-screen steps on `/download` for whichever platform has no store link (nor, on Android, an APK) |
| `GUIDES_BASE_URL` | `/help`: where `guides.json` and the guide videos live (e.g. `https://s3.<domain>/clubspace/downloads/guides`); also allowed as a media origin in the page CSP |
| `APPLE_TEAM_ID`, `IOS_BUNDLE_ID` | AASA; `IOS_BUNDLE_ID` may list several bundle ids, comma-separated |
| `ANDROID_PACKAGE`, `ANDROID_CERT_SHA256` | `assetlinks.json`; both comma-separated (e.g. the Play app-signing key and the upload key) |
| `ADMIN_URL`, `SITE_URL` | set by compose to `https://admin.<domain>` / `https://app.<domain>`: the landing's «Попробовать» link, canonical / Open Graph / sitemap URLs |

**An APK without a store.** `minio-init` makes the bucket's `downloads/` prefix
anonymously readable, so an APK put there is a public link:

```sh
docker compose -f docker-compose.prod.yml --env-file .env.production cp clubspace.apk minio:/tmp/clubspace.apk
docker compose -f docker-compose.prod.yml --env-file .env.production exec minio \
  sh -c 'mc alias set local http://localhost:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null && mc cp /tmp/clubspace.apk local/clubspace/downloads/clubspace.apk'
```

then set `ANDROID_APK_URL=https://s3.<domain>/clubspace/downloads/clubspace.apk`
and apply it with `docker compose -f docker-compose.prod.yml --env-file .env.production up -d client`.
Name each new build differently (`clubspace-1.0.1.apk`)
and point `ANDROID_APK_URL` at it: a CDN in front of storage caches `.apk`
files, so a file replaced under the same name may keep being served stale.

**The site under another name.** The admin links the `/legal/*` pages on
`app.<domain>`, derived from its API address. An install that serves the public
site elsewhere sets `PUBLIC_SITE_URL` (e.g. `https://site.<domain>`): compose
bakes it into the admin as `NEXT_PUBLIC_APP_URL`, so rebuild `admin` after
changing it.

**Video guides in the admin.** Pages of a club and of a federation console that
have a help entry show a «?» button in the header (`/platform`, the club picker
and redirect-only routes have none): what the section is for, what the viewer's
role can do there and, where one exists, the video guide for it. The guides
are read from `GUIDES_BASE_URL` (`${GUIDES_BASE_URL}/guides.json`, see
`.env.production.example`), which compose bakes into the admin as
`NEXT_PUBLIC_GUIDES_BASE_URL` — rebuild `admin` after changing it. The admin's
Content-Security-Policy admits that origin (usually the storage host,
`https://s3.<domain>`). The admin fetches `guides.json` cross-origin: the
bundled MinIO allows any origin, but on external S3 the bucket's CORS rules
must also allow `GET` from the admin origin, or the panel stays text-only.
Unset, or a manifest that can't be fetched: the panel shows its text only. The
«Все видеоинструкции» link goes to `<public site>/help` and is hidden when the
admin has no public site address.

Check after deploy:

```sh
curl -s -o /dev/null -w '%{http_code}\n' https://app.<domain>/join/<a real code>   # 200
curl -sI https://app.<domain>/.well-known/assetlinks.json | grep -i content-type  # application/json
```

The page talks to the API over the compose network (`API_INTERNAL_URL`, set in
`docker-compose.prod.yml`) and caches each answer for a minute.

### A schema change refused to apply

The server container exits and restarts in a loop, and its log ends with Prisma
listing what it would drop and *"Use the --accept-data-loss flag…"*. Nothing
has been deleted. Decide whether losing that data is intended, then:

```bash
# 1. a fresh verified dump — prints "ok: … restore check" or stops here
./deploy/backup-now.sh

# 2. apply the change deliberately
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm --entrypoint sh server -c \
  './node_modules/.bin/prisma db push --schema=./prisma/schema.prisma --url "$DATABASE_URL" --accept-data-loss'
docker compose -f docker-compose.prod.yml --env-file .env.production up -d server
```

### Billing v2 (active-member tiers) — one-time data migration

The update that replaced the Free / Club / Pro plans drops the `PlatformPlan`
table and `WorkspaceBilling.planId`, so its schema would be refused as above.
Run the shipped migration once, after a fresh backup and before starting the
new server: it maps every club that is not suspended onto a fresh trial (at
least 30 days, never ending before a period already paid), gives clubs
without a billing row the same trial, and removes the old plan data — the
push on boot is then purely additive.

```bash
./deploy/backup-now.sh
docker compose -f docker-compose.prod.yml --env-file .env.production exec -T postgres \
  sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < apps/server/scripts/migrate-billing-v2.sql
docker compose -f docker-compose.prod.yml --env-file .env.production up -d server
```

Then set each club's modules, prices and paid periods in the platform console.

### Parallel abonements (direction sets) — one-time data migration

The update that lets a tariff cover a set of directions and a member hold
several abonements at once replaces `Plan.directionId` with the
`PlanDirection` table (and a scope snapshot on every sold abonement,
`SubscriptionDirection`) and drops the single "current abonement" pointer
`WorkspaceMember.subscriptionId`, so its schema would be refused as above. Run
the shipped migration once, after a fresh backup and before starting the new
server: it copies each tariff's direction into the new tables (the abonements
sold on it keep being drawn by that direction only), records which abonement
past visits were deducted from, closes as «Истёк» the live abonements the old
pointer had already left behind (an old bug; a back-to-back renewal's
predecessor is kept) and drops the two columns — the push on boot is then
purely additive.

```bash
./deploy/backup-now.sh
docker compose -f docker-compose.prod.yml --env-file .env.production exec -T postgres \
  sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < apps/server/scripts/migrate-parallel-abonements.sql
docker compose -f docker-compose.prod.yml --env-file .env.production up -d server
```

Ship the new admin and mobile builds with it: the member-abonement endpoints
now return a list of current abonements instead of one.

### Card payments and autopay of clubs (platform YooKassa shop)

Clubs pay ClubSpace by card on the «Подписка ClubSpace» page; the card is saved and each
renewal is charged a day before the paid period ends (retries within
`PLATFORM_GRACE_DAYS`, the owner gets an e-mail and a push each time). Off until
the platform's own shop is configured — then only the console's «отметить оплату»
works, as before.

1. In the YooKassa dashboard of the **platform's** shop (not a club's): enable
   saved payment methods (автоплатежи) — YooKassa support turns it on per shop —
   and the online receipts (54-ФЗ) if you send them through YooKassa.
2. Settings → HTTP notifications: URL `https://api.<domain>/payments/webhooks/platform/yookassa`
   (i.e. `<ROOT_URL>/payments/webhooks/platform/yookassa`), events
   `payment.succeeded` and `payment.canceled`. Notifications are unsigned: the
   server re-reads every payment from the YooKassa API, so a forged call does nothing.
3. In `.env.production`:
   ```
   PLATFORM_YOOKASSA_SHOP_ID=<shopId>
   PLATFORM_YOOKASSA_SECRET_KEY=<live_… secret key>
   PLATFORM_RECEIPT_VAT_CODE=1            # 1 = без НДС … 11 = 22%
   # PLATFORM_RECEIPT_TAX_SYSTEM_CODE=2   # only for a shop with several tax systems
   ```
   `ADMIN_URL` (or an `api.<domain>` `ROOT_URL`) must resolve: YooKassa returns
   the owner to `<ADMIN_URL>/workspace/<id>/billing`.
4. `docker compose … up -d` — the schema change is additive (`PlatformPayment`,
   new nullable/defaulted columns), `db push` applies it without data loss.
5. Check: the club's «Подписка ClubSpace» page shows «Оплатить картой»; the platform console
   card shows the payments list, «Повторить списание сейчас», refunds and the
   autopay switch.

### Offer, DPA and seller requisites (clubs as customers)

Clubs buy ClubSpace under a public offer and a data processing instruction
(`app.<domain>/legal/offer`, `/legal/dpa`, `/legal/requisites`; drafts — see
`docs/legal/README.md`). The club owner's acceptance (who, when, IP, editions)
is recorded at self-serve sign-up, by the console («владелец уже принял
оферту»), on the owner's first card payment, or on the «Подписка ClubSpace» page.

1. Fill the seller's requisites in `.env.production` (`PLATFORM_SELLER_*`, see
   `.env.production.example`). Until NAME, INN, OGRNIP, ADDRESS, BANK_NAME, BIK
   and ACCOUNT are set, the API logs a warning at boot and **card payments and
   autopay of clubs stay off** in production; the pages show «заполняется».
2. Publishing a new edition: deploy the client with the new text first, then set
   `PLATFORM_OFFER_VERSION` / `PLATFORM_DPA_VERSION` to its effective date and
   restart the API. Owners see a banner; after
   `PLATFORM_LEGAL_ACCEPT_GRACE_DAYS` (14) days from that date their payments,
   card binding and module connection are refused until they accept.
   **«Пробные» (DPA 2026-12-01):** after the client with that edition is
   deployed, set `PLATFORM_DPA_VERSION=2026-12-01` and restart the API. Until
   then no owner can accept it, so no club can switch on the public trial form
   (manual entry and the pipeline work regardless).
3. Schema change is additive (`ClubLegalAcceptance`).

### Trial guards and «пробный период с картой»

A trial is bounded (`PLATFORM_TRIAL_*`, see `.env.production.example`): VIDEO
up to 2 ГБ stored and 10 h watched a month, no branded app, at most
`PLATFORM_TRIAL_EMAIL_LIMIT` e-mails from the club to people (sign-in codes are
never counted). The owner gets an e-mail and a push with the quote on trial
days 23 and 28 (hourly autopay pass); an unpaid club goes past due → suspended
as before and is archived `PLATFORM_ARCHIVE_AFTER_DAYS` after suspension
(hidden from members and the public listing; nothing deleted).

«Пробный период с картой» (off by default, `PLATFORM_CARD_TRIAL_ENABLED`; the
console switches it per club): the owner binds a card on «Подписка ClubSpace». YooKassa saves
a card only with a real payment (`save_payment_method`; zero-amount payments are
refused and the separate payment-methods API needs a manager to enable it), so
the card is bound with a `PLATFORM_CARD_CHECK_AMOUNT` (1 ₽) payment that is
refunded as soon as it succeeds. When the trial ends, the hourly autopay pass
charges the first period — with the setup fee — once. Schema change is additive.

## Расшифровка речи (Whisper)

Automatic subtitles, chapters from speech, «Техники» mentions from what the
coach says and search over speech all start from a transcript, and the worker
makes one only with [whisper.cpp](https://github.com/ggml-org/whisper.cpp) and a
model. Both are opt-in: the default worker image has neither, so an install
without them has no transcripts (OCR chapters from on-screen titles still work).

1. **Image.** In `.env.production` set `WITH_WHISPER=1`, then rebuild the worker
   (`sudo ./deploy/update.sh --force`, or by hand
   `docker compose -f docker-compose.prod.yml --env-file .env.production build video-worker`).
   The build compiles a pinned whisper.cpp release (≈ 10–20 min, repeated when
   updates are more than a week apart because `update.sh` prunes older build
   cache; the image grows by ≈ 10 MB). `WITH_WHISPER` must be exactly `1`. It is a portable CPU build: every ggml CPU
   variant is compiled (amd64: SSE4.2 up to AVX-512; arm64: armv8.0 up to
   armv9.2) and the fastest one the CPU supports is loaded at run time, so the
   same image runs on an old Celeron and on a new EPYC. `whisper-cli` is on
   `PATH`; leave `WHISPER_CLI_PATH` empty.
2. **Model, once.** Not in the image (size) — in the `whisper_models` volume,
   which the worker mounts read-only at `/models`:
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.production \
     run --rm whisper-model small
   ```
   `deploy/whisper-model.sh` downloads a pinned revision and checks its SHA-256;
   a re-run with a verified file does nothing. All three are multilingual
   (Russian and English in one model):

   | Model | Size | When |
   |---|---|---|
   | `small` | 488 MB | **recommended**: good Russian and English, technique names mostly right |
   | `medium` | 1.5 GB | better on noisy mat audio; ≈ 3× slower than `small` — only on 8+ fast cores |
   | `base` | 148 MB | weak or old CPUs (a NAS, a 2-core VDS); noticeably more misheard terms |
3. **Env.** In `.env.production`:
   ```
   WHISPER_MODEL_PATH=/models/ggml-small.bin
   # Optional: chapters from speech and the Russian subtitle track need a chat model
   # CHAPTERS_LLM_BASE_URL=https://openrouter.ai/api/v1
   # CHAPTERS_LLM_MODEL=openai/gpt-4.1-mini
   # CHAPTERS_LLM_API_KEY=sk-or-…
   ```
   then `docker compose -f docker-compose.prod.yml --env-file .env.production up -d video-worker`.
   The worker's first log line lists what is on (`whisper`, `chaptersLlm`). From
   now on every new upload gets a transcript right after its transcode.
4. **Existing videos, once.** Videos transcoded before have no transcript. The
   backfills run inside the worker container, straight against the database —
   no per-video limit of the admin's «Пересоздать» — one video at a time, and are
   idempotent: a re-run (after an interruption, a worker restart, a failed
   video) only picks up what is still missing. Start them under `nohup` (or in
   `tmux`) so an SSH disconnect does not stop them:
   ```bash
   cd /opt/clubspace   # the checkout
   C="docker compose -f docker-compose.prod.yml --env-file .env.production"
   # transcripts + automatic subtitles for every ready video without a transcript
   nohup $C exec -T video-worker node apps/video-worker/scripts/backfill-transcripts.js \
     > backfill-transcripts.log 2>&1 &
   tail -f backfill-transcripts.log   # ends with a summary; exit code 1 if a video failed
   # then «Техники» from the new transcripts (seconds, no download)
   $C exec -T video-worker node apps/video-worker/scripts/backfill-techniques.js
   ```
   Optional, with `CHAPTERS_LLM_*` set: chapters from speech for videos that
   were scanned before Whisper and have no chapters a coach wrote —
   `backfill-chapters.js --rescan-auto` the same way. It re-does every video
   without a manual chapter (its OCR chapters are rebuilt too, so it takes about
   as long as the transcript backfill again); videos with any manual chapter are
   never touched. Details: `apps/video-worker/README.md`.

**Speed and CPU.** `whisper-cli` uses 4 threads (more cores do not speed up one
video, they keep the transcodes responsive meanwhile); the worker runs one
transcript at a time, next to the transcodes — a backfill started by hand runs
beside it, so during a backfill two may overlap (a timed-out video is picked up
again by the next backfill run). Measured: `base` transcribes 2 minutes of speech
in 18 s on 4 threads of a recent ARM CPU (≈ 6–7× faster than real time);
`small` is ≈ 3× slower than `base`, `medium` ≈ 3× slower than `small`. On 4–8
cores of a current x86 CPU (AVX2) expect `small` at roughly 2–4× real time — a
60-minute lesson in 15–30 minutes, so an archive of 100 one-hour lessons takes
one to two days. Each transcript has to finish within the video's own length
(at most an hour), so a CPU that cannot transcribe in real time needs the
smaller model. Keep `TRANSCODE_CONCURRENCY=1`: a second encode beside Whisper
only slows both down.

## Rollback

`deploy/update.sh` rolls back by itself when the new version does not come up
(see *Updates*): the previous images are kept as `clubspace.local/<service>:rollback`
and re-tagged, the checkout is moved back and the old containers started. By
hand, the same:

```bash
for s in server video-worker admin client; do docker tag clubspace.local/$s:rollback clubspace.local/$s:latest; done
git log --oneline -5 && git checkout <previous-sha>
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --no-build
```

Data volumes are preserved — only the application image is rolled back. A
one-off data migration is not undone; for that, restore the backup `update.sh`
took first (`deploy/restore.sh --to-production <key> --yes`, the key is in the
update alert).

## Backups

Two things need backing up, and losing either one is unrecoverable: the database
(accounts, memberships, progress, schedule) and the object store (every video
anyone uploaded). Both are automatic — two services in the stack, nothing to
add to cron:

- **`db-backup`** — a dump when the container starts (`./deploy/backup-now.sh`
  forces one) and then every `BACKUP_INTERVAL_HOURS` (24). Each dump is **restored into a scratch database and checked** before it
  counts; only then are dumps older than `BACKUP_RETENTION_DAYS` pruned, and the
  newest `BACKUP_KEEP_MIN` are always kept, so a run of failures can never age
  out the last good ones. Files: `$BACKUP_DIR/db-<UTC timestamp>.dump`.
- **`media-backup`** — an incremental `mc mirror` of the bucket into
  `$BACKUP_DIR/media/`. One copy that grows as videos are added; deleting a
  video in the app does not delete it from the backup.

A failed round leaves `LAST_FAILURE` (database) or `LAST_MEDIA_FAILURE` (media)
in `$BACKUP_DIR` and is logged: `docker compose -f docker-compose.prod.yml --env-file .env.production logs
db-backup media-backup`.

**Off the machine.** `BACKUP_DIR` (default `/var/backups/clubspace`) is a host
path. On the same disk as the data it does not survive that disk dying, and on
the same host it does not survive the host being stolen, burnt or encrypted by
ransomware. A second disk or a NAS mount is better than nothing; a copy in
another building is the real thing — see *Off-host backups* below.

**Know when it stops.** Set `BACKUP_HEALTHCHECK_URL` to a healthchecks.io-style
ping URL. Every round pings it on success and `<url>/fail` on failure — database
*or* media — and the service alerts you when the pings stop or fail.

Restore the database (stops the apps and the backup job first, so nothing writes
or dumps mid-restore):

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production stop server video-worker db-backup
docker compose -f docker-compose.prod.yml --env-file .env.production exec -T postgres sh -c 'dropdb -U postgres clubspace && createdb -U postgres clubspace'
docker compose -f docker-compose.prod.yml --env-file .env.production exec -T postgres pg_restore -U postgres -d clubspace --no-owner \
  < /var/backups/clubspace/db-YYYY-MM-DDTHHMMSSZ.dump
docker compose -f docker-compose.prod.yml --env-file .env.production start server video-worker db-backup
```

Restore the object store from the mirror:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm --entrypoint sh media-backup -c \
  'mc alias set local http://minio:9000 "$S3_ACCESS_KEY_ID" "$S3_SECRET_ACCESS_KEY" &&
   mc mirror --overwrite /backups/media/clubspace local/clubspace'
docker compose -f docker-compose.prod.yml --env-file .env.production up minio-init   # re-applies the bucket policy
```

The mirror is a plain directory tree, so restored objects lose their stored
Content-Type and come back as `application/octet-stream`. Video playback is
unaffected (the manifest proxy sets types); thumbnails without a file extension
may need to be re-uploaded.

### Off-host backups (S3, encrypted)

`deploy/backup-s3.sh` runs nightly (systemd timer `clubspace-backup`, 03:30)
and before every `update.sh`:

1. `pg_dump -Fc` from the running Postgres, plus the exact row count of every
   table (`*.counts.tsv`);
2. checks the dump lists as many tables as the database has, encrypts it with
   AES-256 (`BACKUP_ENCRYPTION_KEY`, PBKDF2) and proves it decrypts back;
3. uploads to `<BACKUP_S3_BUCKET>/<BACKUP_S3_PREFIX>/db/daily/`; the first good
   backup of an ISO week / month is also copied to `weekly/` / `monthly/`;
4. keeps the newest 7 daily, 4 weekly, 6 monthly (`BACKUP_KEEP_*`);
5. with external S3, mirrors the video bucket to `<prefix>/media/` (new and
   changed objects; a deletion in the app is not propagated);
6. alerts on any failure; `healthcheck.sh` alerts when the last success is
   older than 30 h.

Where it goes is one setting. `BACKUP_S3_ENDPOINT` empty → the stack's own
MinIO (bucket created on demand): protects against a bad update or a dropped
table, **not** against losing the server. Set it to any external S3 (Selectel
`https://s3.ru-1.storage.selcloud.ru`, Timeweb `https://s3.twcstorage.ru`,
Yandex, Backblaze…) with `BACKUP_S3_ACCESS_KEY_ID` / `_SECRET_ACCESS_KEY` and an
existing `BACKUP_S3_BUCKET` for the real thing. The app containers never see
these keys (blanked in `docker-compose.prod.yml`).

**Store `BACKUP_ENCRYPTION_KEY` — in fact the whole `.env.production` — in a
password manager, off this machine.** Without the key no backup can be read;
without `ENCRYPTION_SECRET` and the JWT secrets a restored database comes back
with unreadable encrypted fields and every session invalid.

```bash
sudo ./deploy/restore.sh --list                              # what is in S3
sudo ./deploy/restore.sh --check latest                      # restore into a throwaway container, compare row counts
sudo ./deploy/restore.sh --download latest /root/db.dump     # decrypted pg_restore archive
sudo ./deploy/restore.sh --to-production daily/db-<stamp>.dump.enc --yes
```

`--to-production` stops `server`, `video-worker` and `db-backup`, saves the
current database to `/var/lib/clubspace/pre-restore-<stamp>.dump`, recreates the
database from the backup and starts them again. Videos from the S3 mirror:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm --no-deps --entrypoint sh media-backup -c \
  'mc alias set local http://minio:9000 "$S3_ACCESS_KEY_ID" "$S3_SECRET_ACCESS_KEY" &&
   mc alias set bk <BACKUP_S3_ENDPOINT> <key id> <secret> &&
   mc mirror --overwrite bk/<bucket>/<prefix>/media/clubspace local/clubspace'
docker compose -f docker-compose.prod.yml --env-file .env.production up minio-init
```

### Restore check — monthly, automatic

A backup nobody has restored is a hope, not a backup. On the 2nd of every
month `clubspace-restore-check.timer` runs `restore.sh --check latest --report`:
it downloads and decrypts the newest daily backup, restores it into a scratch
`postgres` container with no network, and compares every table's row count with
the counts recorded at backup time (tolerance 1 % or 5 rows — rows written in
the second between dump and count). The result — pass or fail, with the
largest tables and the time the restore took — arrives as an alert. Production
is not touched.

Once a year, also rebuild on another machine from nothing but the bucket and
the password manager: `bootstrap.sh` on a fresh VDS with the saved
`.env.production` copied to `/opt/clubspace/` first, then
`restore.sh --to-production latest --yes` and the media mirror above. Time it —
that is your real recovery time. The recovery point is the last nightly dump,
so up to a day of attendance and payments can be lost; when that stops being
acceptable, move Postgres to a managed service with point-in-time recovery.

## Monitoring

Sign-in is a code sent by email, so a dead mail relay locks everyone out. The
server now notices: after a failed delivery it re-checks SMTP before issuing the
next code and, while mail is down, answers with an explicit "почта временно не
работает" error that the apps show — instead of a code that never arrives.
`deploy/healthcheck.sh` watches the rest every 5 minutes (systemd timer
`clubspace-healthcheck`, installed by `bootstrap.sh`) and alerts to Telegram
and/or e-mail — no paid service: public `/healthz` (and, when it fails, whether
the server container itself still answers), `/readyz` (database, Redis, SMTP),
every compose service running and not unhealthy, the admin/app policy allowing
the server's `ROOT_URL` (`api-origin`, video preview), disk usage of `/`, Docker's
data dir and `BACKUP_DIR` (`ALERT_DISK_PERCENT`, 85), age of the last S3 backup
(`ALERT_BACKUP_MAX_AGE_HOURS`, 30), the local backup failure markers, and the
TLS certificates of all five names (`ALERT_CERT_MIN_DAYS`, 14). A failing check
alerts once, again every `ALERT_REPEAT_HOURS` (6) while it stays down, and once
more when it recovers. `sudo ./deploy/healthcheck.sh --test-alert` checks the
channels. It runs on the box it watches, so it cannot report the box itself
being off — for that, also point a free external monitor (UptimeRobot,
healthchecks.io) at `https://api.<domain>/readyz`.

## Caveats

- **There is no migration history.** The schema is applied with `prisma db
  push`. Additive changes apply on boot; anything that would drop data stops
  the server until you apply it deliberately (*Updates* above). The verified
  nightly dump is the safety net either way.
- **MinIO comes from Chainguard's build.** MinIO stopped publishing community
  images, archived its repository and removed the images from Docker Hub;
  quay.io refuses anonymous pulls too. `cgr.dev/chainguard/minio` is built from
  source and free, and reads volumes the old image wrote (it runs as root for
  exactly that). Chainguard only publishes floating `latest` tags, so both
  images are pinned by digest in the compose files; bump them deliberately
  (`docker buildx imagetools inspect cgr.dev/chainguard/minio:latest-dev`).
  Set `MINIO_IMAGE` / `MINIO_CLIENT_IMAGE` to use another build.
  Upstream is frozen, so plan a move to another S3-compatible store eventually.
- **Storage accounts.** `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` are MinIO's
  root keys and only `minio-init` and `media-backup` hold them. `minio-init`
  (`deploy/minio-init.sh`) creates two service accounts on every run:

  | Account | Used by | Allowed |
  |---|---|---|
  | `clubspace-server` (`S3_SERVER_*`) | API | read, write, delete objects in the bucket; list it; abort an unfinished multipart upload. Presigned upload and playback URLs act with these rights |
  | `clubspace-worker` (`S3_WORKER_*`) | video worker | read `raw/*`; read, write and delete `hls/*`; list `hls/`; write (not delete) `thumbnails/*` for auto-generated covers |

  Neither can create buckets, change policies or reach the admin API. To rotate
  a secret, change it in `.env.production`, then
  `docker compose -f docker-compose.prod.yml --env-file .env.production up -d minio-init server video-worker`.
  The worker container gets no `.env.production` at all — only the handful of
  variables it reads — since it is the one parsing untrusted uploads.
- **The public `s3.` name serves objects, nothing else.** Caddy passes only
  GET/HEAD/PUT/OPTIONS on `/<bucket>/<key>`; the server and the worker do their
  listings and deletes against `http://minio:9000` on the internal network.
- **Video uploads.** The browser uploads straight to storage. A video no bigger
  than `S3_MULTIPART_PART_MB` (default 64 MiB) goes in one presigned PUT; a
  bigger one, when the client says it can (`multipart: true` — the admin and
  the demo scripts do; an admin tab from an older build keeps the single PUT),
  as an S3 multipart upload — one presigned PUT per part of that size, three
  at a time, each retried, then the server checks every planned part came
  back, assembles them (`CompleteMultipartUpload`) and measures the result against
  `MAX_VIDEO_UPLOAD_MB`. No single request to storage is then larger than one
  part, which is what lets `s3.` sit behind Cloudflare: its free plan refuses
  request bodies over 100 MB. `S3_MULTIPART_PART_MB` must be 5–90 (S3's minimum
  part, and room under Cloudflare's limit); the server refuses to boot outside
  that. The browser completes an upload with each part's `ETag` response
  header, so storage CORS must expose it: MinIO does by default (its CORS
  handler exposes `ETag` with the other S3 headers, origins `*` unless
  `MINIO_API_CORS_ALLOW_ORIGIN` narrows them). On external S3 the bucket's CORS
  needs `AllowedMethods: PUT`, the admin origin in `AllowedOrigins` and
  `ExposeHeaders: ["ETag"]`. A cancelled or failed upload is aborted (its parts
  dropped) and its video removed. An upload nobody finished or aborted (a
  closed tab) leaves its video in the library as still uploading until someone
  deletes it, which aborts the upload too; its parts are cleaned up by storage
  itself meanwhile — MinIO after 24 h (`MINIO_API_STALE_UPLOADS_EXPIRY`), on
  AWS S3 add a lifecycle rule `AbortIncompleteMultipartUpload`. The server
  account needs
  `s3:AbortMultipartUpload` (granted by `minio-init`; after updating from an
  older version run `up minio-init` once).
- **Postgres, Redis and MinIO are not exposed to the host.** They are reachable
  only on the internal `bjj_net` network. For a `psql` shell:
  `docker compose -f docker-compose.prod.yml --env-file .env.production exec postgres psql -U postgres -d clubspace`.
  MinIO's console (9001) is deliberately unpublished as well; use
  `docker compose -f docker-compose.prod.yml --env-file .env.production exec minio mc ...` for one-off
  commands, or forward the port over SSH if you want the web UI.
- **Bucket access policy.** The bucket is **private** so course videos cannot be
  fetched by guessing a key — playback works only through the membership-checked
  manifest proxy, which signs short-lived segment URLs. Only `thumbnails/*` and
  `subtitles/*` are anonymously readable, because the apps load those unsigned
  (plus `playlists/*`, where course covers lived before they moved under
  `thumbnails/`, and `downloads/*`, for app files such as an APK linked by
  `ANDROID_APK_URL`). `minio-init` in `docker-compose.prod.yml` sets this on
  every run; the dev stack mirrors it.
- **Caddy persists certificates** in the `caddy_data` named volume — never
  delete that volume unless you want to re-issue from Let's Encrypt, which is
  rate-limited.
- **Storage and the app share one uplink.** If viewers start buffering, the
  first thing to check is upstream bandwidth, not the server's CPU.
