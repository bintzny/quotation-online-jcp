# คู่มือขึ้นระบบจริงบน Hostinger VPS (M8)

ตัดสินใจ 11 ธ.ค. 2026: จดโดเมนใหม่และวางทั้งระบบบน Hostinger VPS (KVM 2, Ubuntu 24.04) คู่มือ Render เดิมย้ายไปที่ [deploy-render.md](deploy-render.md)

ไฟล์ที่ใช้อยู่ใน [`deploy/vps/`](../deploy/vps):

| ไฟล์ | หน้าที่ |
|---|---|
| `compose.yaml` | ทุกส่วนของระบบ (ดูตารางด้านล่าง) |
| `Caddyfile` | HTTPS และส่ง IP จริงของผู้ใช้ให้แอป |
| `env.template` | แม่แบบค่าตั้งค่า คัดลอกเป็น `.env` บนเครื่อง |
| `setup-server.sh` | เตรียมเครื่องใหม่ครั้งเดียว: อัปเดต, firewall, swap, Docker |
| `update.sh` | ติดตั้งครั้งแรกและอัปเดตเวอร์ชัน: สำรอง → ดึงโค้ด → build → migration → เปิดใหม่ |
| `backup.sh` | สำรองฐานข้อมูลและไฟล์ ทุกคืน |
| `restore-drill.sh` | ซ้อมกู้คืนเดือนละครั้ง โดยไม่แตะฐานข้อมูลจริง |
| `scheduler.mjs` | งานตั้งเวลา (เตือนคำขออนุมัติ, งานรายชั่วโมง) |

## ภาพรวม

| ส่วน (container) | ทำอะไร | หมายเหตุ |
|---|---|---|
| `caddy` | รับคำขอจากอินเทอร์เน็ตที่พอร์ต 80/443 ขอและต่ออายุใบรับรอง HTTPS (Let's Encrypt) เอง | ใบรับรองเก็บใน volume `caddy_data` |
| `web` | แอป Next.js + Chromium สำหรับ PDF | รันด้วย user `node` ไฟล์อยู่ใน volume `files` (`/var/data/storage`) |
| `db` | PostgreSQL 17 | **ไม่เปิดพอร์ตออกอินเทอร์เน็ต** เข้าถึงได้เฉพาะ container ในเครื่อง |
| `migrate` | รัน migration ฐานข้อมูลแล้วจบ | `web` เริ่มหลัง migration สำเร็จเท่านั้น |
| `scheduler` | เรียกงานตั้งเวลา: `approval-reminders` ทุก 15 นาที, `daily` ทุกชั่วโมงนาทีที่ 5 (เวลา UTC) | เรียกภายในเครื่องด้วย `CRON_SECRET` |

ข้อจำกัดที่ต้องรู้:
- ทุกอย่างอยู่บนเครื่องเดียว ถ้าเครื่องมีปัญหา ระบบหยุดทั้งหมดจนกว่าจะแก้หรือกู้คืน
- **ต้องมีคนดูแลเครื่อง** (ข้อ 11) ระบบติดตั้งอัปเดตความปลอดภัยของ Ubuntu เองแล้ว แต่ต้องมีคนดูพื้นที่ดิสก์ ผลสำรองข้อมูล และรีสตาร์ทเครื่องเป็นครั้งคราว
- ระหว่างอัปเดตเวอร์ชัน ระบบหยุดประมาณ 1 นาที จึงอัปเดตนอกเวลาทำงาน

## 1. สิ่งที่ต้องเตรียม

- [ ] VPS Hostinger KVM 2 ระบบ **Ubuntu 24.04** (Plain OS ไม่มีแผงควบคุม) พร้อมรหัสผ่าน root หรือ SSH key ที่ตั้งตอนซื้อ
- [ ] โดเมนใหม่ และเลือกที่อยู่ของระบบ เช่น `quotation.<โดเมน>` หรือใช้โดเมนหลักตรง ๆ
- [ ] บัญชี GitHub ที่เข้าถึง repo นี้ได้ (เพื่อเพิ่ม deploy key)
- [ ] อีเมลของแอดมินคนแรก
- [ ] บริษัทนำร่อง: โลโก้ (PNG/JPG), ข้อมูลหัวกระดาษ, รายชื่อผู้ใช้และบทบาท, ไฟล์ลูกค้า/สินค้าจาก Express

## 2. ชี้โดเมนมาที่ VPS

1. hPanel → VPS → ดู **IPv4** ของเครื่อง
2. hPanel → Domains → DNS ของโดเมน → เพิ่มระเบียน **A**: ชื่อ `quotation` (หรือ `@` ถ้าใช้โดเมนหลัก) → IPv4 ของ VPS, TTL 300
   - ถ้ามีระเบียน A หรือ AAAA เดิมของชื่อเดียวกันที่ชี้ไปที่อื่น (เช่นหน้าจอดโดเมน) ให้ลบออก
3. ตรวจจากเครื่องตัวเอง: `nslookup quotation.<โดเมน>` ต้องได้ IP ของ VPS ก่อนไปข้อ 5 (ปกติไม่กี่นาที บางครั้งนานถึงหลายชั่วโมง)

## 3. เตรียมเครื่อง (ครั้งเดียว)

เข้าเครื่องด้วย `ssh root@<IP>` (หรือ Browser terminal ใน hPanel)

1. ติดตั้ง git แล้วสร้าง deploy key แบบอ่านอย่างเดียวสำหรับดึงโค้ด

   ```sh
   apt-get update && apt-get install -y git
   ssh-keygen -t ed25519 -f ~/.ssh/github_deploy -N "" -C "quotation-vps"
   cat ~/.ssh/github_deploy.pub
   ```

2. GitHub → repo `quotation-online-jcp` → Settings → **Deploy keys** → Add deploy key → วางข้อความที่ได้ **ไม่ต้องติ๊ก Allow write access**
3. ดึงโค้ดมาที่ `/opt/quotation`

   ```sh
   printf 'Host github.com\n  IdentityFile ~/.ssh/github_deploy\n  IdentitiesOnly yes\n' >> ~/.ssh/config
   git clone git@github.com:bintzny/quotation-online-jcp.git /opt/quotation
   ```

4. เตรียมเครื่อง: อัปเดตระบบ, ติดตั้งอัปเดตความปลอดภัยอัตโนมัติ, fail2ban, swap 4 GB, firewall (เปิดเฉพาะ SSH/80/443), Docker

   ```sh
   sh /opt/quotation/deploy/vps/setup-server.sh
   ```

5. ถ้าเปิด Firewall ใน hPanel ไว้ ต้องอนุญาตพอร์ต 22, 80, 443 ที่นั่นด้วย
6. **SSH (ทำเองด้วยความระวัง)**: แนะนำให้เข้าด้วย SSH key แล้วปิดการเข้าด้วยรหัสผ่าน ทดสอบว่าเข้าด้วย key ได้ในหน้าต่างใหม่ก่อนปิดรหัสผ่านทุกครั้ง ถ้าพลาด ยังเข้าผ่าน Browser terminal ใน hPanel ได้

## 4. ตั้งค่า

```sh
cd /opt/quotation/deploy/vps
cp env.template .env
chmod 600 .env
openssl rand -hex 32    # รัน 3 ครั้ง ได้ค่าสำหรับ POSTGRES_PASSWORD, BETTER_AUTH_SECRET, CRON_SECRET
nano .env
```

- `APP_DOMAIN`: ที่อยู่ของระบบ **ไม่ใส่** `https://` เช่น `quotation.example.com`
- `POSTGRES_PASSWORD`, `BETTER_AUTH_SECRET`, `CRON_SECRET`: ค่าสุ่มจาก `openssl` คนละค่า **ห้ามคัดลอกไปเก็บในแชตหรืออีเมล** ถ้าต้องเก็บสำรอง ให้เก็บในตัวจัดการรหัสผ่านของบริษัท
- `SEED_ADMIN_EMAIL`: อีเมลแอดมินคนแรก
- `RESEND_API_KEY`, `MAIL_FROM`: **เว้นว่าง** (ปิดอีเมล ดูข้อ 12)
- `LINE_CHANNEL_SECRET`, `LINE_CHANNEL_ACCESS_TOKEN`: เว้นว่างไว้ก่อนได้ ใส่ภายหลังตามข้อ 13
- `POSTGRES_PASSWORD` ตั้งได้ครั้งเดียวก่อนติดตั้ง ถ้าเปลี่ยนภายหลังต้องเปลี่ยนในฐานข้อมูลด้วย

## 5. ติดตั้ง

```sh
cd /opt/quotation/deploy/vps
sh update.sh
```

- ครั้งแรก build image ใช้เวลาประมาณ 5–15 นาที
- สคริปต์รัน migration (รวมการตั้งเขตเวลาฐานข้อมูลเป็น UTC) แล้วเปิดทุกส่วน และรอจน `web is healthy`
- ถ้าค่าใน `.env` ขาดหรือผิด `web` จะไม่เริ่มทำงาน ดูสาเหตุด้วย `docker compose logs --tail 50 web` (บรรทัด `[config] …`)
- log จะมีคำเตือน `RESEND_API_KEY is not set: email is off` ซึ่งเป็นเรื่องปกติ
- เปิด `https://<APP_DOMAIN>/api/health` ต้องได้ `{"ok":true,"db":true,"timezone":true,"storage":true}`
  - ถ้า HTTPS ยังไม่ขึ้น ดู `docker compose logs caddy` สาเหตุที่พบบ่อยคือ DNS ยังไม่ชี้มาที่เครื่อง หรือพอร์ต 80/443 ถูกปิดใน firewall ของ hPanel (Caddy ลองขอใบรับรองใหม่เอง)

## 6. แอดมินคนแรก

```sh
cd /opt/quotation/deploy/vps
docker compose run --rm migrate sh -c 'cd /opt/tools && PATH=/opt/tools/node_modules/.bin:$PATH node node_modules/prisma/build/index.js db seed && cat .dev-credentials.txt'
```

- seed สร้างแอดมินจาก `SEED_ADMIN_EMAIL` เฉพาะเมื่อยังไม่มีผู้ใช้เลย รหัสผ่านชั่วคราวแสดงบนจอครั้งเดียว ไฟล์หายไปพร้อม container (`--rm`)
- เข้าสู่ระบบ แล้วเปลี่ยนรหัสผ่านและตั้ง 2FA ตามที่ระบบบังคับ
- **ห้ามรัน `db seed -- --demo` บนเครื่องจริง** (สร้างผู้ใช้และบริษัทตัวอย่าง)

## 7. ตรวจ IP ผู้ใช้

บน VPS ไม่มี proxy อื่นอยู่หน้า Caddy จึงตั้ง `CLIENT_IP_HEADER=x-real-ip` ไว้ใน `compose.yaml` แล้ว (Caddy เขียนทับ header นี้ด้วย IP ที่ต่อเข้ามาจริง ผู้ใช้ปลอมไม่ได้) ตรวจหนึ่งครั้งจากเครื่องของตัวเอง (Git Bash):

```sh
read -rs CRON_SECRET    # วางค่า CRON_SECRET จาก .env แล้วกด Enter (ไม่แสดงบนจอ)
curl -X POST -H "Authorization: Bearer $CRON_SECRET" -H "X-Real-IP: 1.2.3.4" -H "X-Forwarded-For: 1.2.3.4" \
     https://<APP_DOMAIN>/api/ops/ip-check
```

`resolved` ต้องเป็น public IP ของเครื่องเรา **ไม่ใช่** `1.2.3.4` ถ้าวันหลังเอา Cloudflare (proxy) มาไว้หน้าระบบ ต้องเปลี่ยนค่านี้ ดู [deploy-render.md ข้อ 6](deploy-render.md#6-ตรวจ-ip-ผู้ใช้)

## 8. ตรวจหลังขึ้นระบบ

- [ ] `/api/health` ได้ `ok: true`
- [ ] จากเครื่องพัฒนา: `node tests/smoke/m8-security.mjs https://<APP_DOMAIN>` ผ่านทุกข้อ (ทดสอบแบบไม่ล็อกอินเท่านั้น ไม่ส่งรหัสผ่านใด ๆ)
- [ ] งานตั้งเวลา: หลังเปิดระบบ 15 นาที `docker compose logs scheduler` ต้องมี `approval-reminders: HTTP 200` และภายใน 1 ชั่วโมงมี `daily: HTTP 200`
- [ ] สร้างใบเสนอราคา → ดาวน์โหลด PDF ภาษาไทย → ขออนุมัติ → อนุมัติบนมือถือ → กด "ส่งลูกค้าแล้ว"
- [ ] เขตเวลาและข้อมูล: `docker compose exec web sh -c 'cd /opt/tools && node db-check.mjs'` ต้องได้ `database time zone: UTC`
- [ ] หลังอัปโหลดโลโก้และส่งใบเสนอราคาแล้ว รัน `docker compose up -d --force-recreate web` โลโก้ ลายเซ็น และ PDF ที่ส่งแล้วต้องยังอยู่
- [ ] พอร์ตฐานข้อมูลไม่เปิดออกอินเทอร์เน็ต: จากเครื่องตัวเอง `curl -m 5 telnet://<IP>:5432` ต้องเชื่อมต่อไม่ได้

## 9. สำรองข้อมูลและซ้อมกู้คืน

สำรอง 3 ชั้น เพราะชั้นที่ 1 และ 2 อยู่ที่ Hostinger ทั้งคู่:

| ชั้น | อะไร | เก็บนานเท่าไร |
|---|---|---|
| 1. `backup.sh` ทุกคืน 02:30 เวลาไทย | ฐานข้อมูล (`pg_dump`) + ไฟล์ทั้งหมด ไว้ที่ `/var/backups/quotation` บนเครื่อง | 14 วัน |
| 2. สำรองอัตโนมัติรายวันของ Hostinger (บริการเสริมที่ซื้อ) | ทั้งเครื่อง | ตามแพ็กเกจ Hostinger |
| 3. สำเนานอก Hostinger | ดาวน์โหลดไฟล์จากชั้น 1 ไปเก็บที่เครื่องหรือ storage ของบริษัท | สัปดาห์ละครั้งขึ้นไป |

ตั้งชั้นที่ 1 (ครั้งเดียว):

```sh
echo '30 19 * * * root sh /opt/quotation/deploy/vps/backup.sh >> /var/log/quotation-backup.log 2>&1' > /etc/cron.d/quotation-backup
sh /opt/quotation/deploy/vps/backup.sh     # ลองรันทันที ต้องขึ้น "backup ok"
```

ชั้นที่ 3 จากเครื่องของบริษัท (Git Bash): `scp "root@<IP>:/var/backups/quotation/*-$(date -u +%Y%m%d)-*" D:/backup-quotation/` (ไฟล์มีข้อมูลลูกค้า เก็บในที่ที่จำกัดคนเข้าถึง)

**ซ้อมกู้คืนเดือนละครั้ง** (และครั้งแรกก่อนเปิดนำร่อง):

```sh
cd /opt/quotation/deploy/vps && sh restore-drill.sh
```

สคริปต์กู้ backup ล่าสุดลงฐานข้อมูลชั่วคราว `quotation_drill` เทียบจำนวนแถวกับฐานข้อมูลจริง แล้วลบทิ้ง จดเวลาที่ใช้ไว้

**กู้คืนจริง** (ข้อมูลเสียหาย) ทำนอกเวลาทำงาน และสำรองสถานะปัจจุบันไว้ก่อนด้วย `sh backup.sh`:

```sh
cd /opt/quotation/deploy/vps
docker compose stop web scheduler
docker compose exec -T db dropdb -U quotation quotation
docker compose exec -T db createdb -U quotation quotation
docker compose exec -T db pg_restore -U quotation -d quotation --no-owner < /var/backups/quotation/db-<วันเวลา>.dump
# ถ้าไฟล์เสียหายด้วย:
docker compose run --rm --no-deps -T --entrypoint sh web -c 'rm -rf /var/data/storage && tar -C /var/data -xzf -' < /var/backups/quotation/files-<วันเวลา>.tar.gz
docker compose up -d
```

ถ้าเครื่องเสียทั้งเครื่อง: กู้จากสำรองของ Hostinger (ชั้น 2) หรือเตรียมเครื่องใหม่ตามข้อ 3–5 แล้วกู้จากชั้น 3 ด้วยคำสั่งข้างบน

## 10. อัปเดตเวอร์ชันใหม่

```sh
cd /opt/quotation/deploy/vps && sh update.sh
```

- ทำนอกเวลาทำงาน สคริปต์สำรองข้อมูลก่อนทุกครั้ง แล้วดึง `master` → build → migration → เปิดใหม่
- ย้อนเวอร์ชัน: `git -C /opt/quotation log --oneline -5` หา commit ก่อนหน้า → `git -C /opt/quotation checkout <commit>` → `docker compose build web && docker compose up -d` (migration ไม่ถูกย้อน จึงเขียน migration แบบไม่ลบคอลัมน์ที่เวอร์ชันเก่ายังใช้ ถ้าจำเป็นให้กู้ฐานข้อมูลจาก backup ก่อนอัปเดต)
- **หลังย้อนเวอร์ชัน ก่อนอัปเดตครั้งถัดไป** ต้องกลับมาที่ `master` ก่อน: `git -C /opt/quotation checkout master` แล้วจึงรัน `sh update.sh` ถ้าข้ามขั้นนี้ `update.sh` จะหยุดที่ "fetch code" เพราะ git ไม่ได้อยู่บน branch ใด (ระบบที่เปิดอยู่ไม่กระทบ) และให้รอจน `master` มีตัวแก้ปัญหาแล้ว ไม่เช่นนั้นจะได้เวอร์ชันที่มีปัญหากลับมา

## 11. ดูแลเครื่องประจำเดือน

| ตรวจ | คำสั่ง | ต้องได้ |
|---|---|---|
| ทุกส่วนทำงาน | `docker compose ps` | `web` เป็น `healthy` ส่วนอื่น `running` |
| สำรองข้อมูล | `tail -5 /var/log/quotation-backup.log` | `backup ok` ทุกคืน |
| พื้นที่ดิสก์ | `df -h /` | ใช้ไม่เกิน 80% |
| ต้องรีสตาร์ทหรือไม่ | `ls /var/run/reboot-required` | ถ้ามีไฟล์ ให้ `reboot` นอกเวลาทำงาน ระบบเปิดเองหลังเครื่องขึ้น |
| งานตั้งเวลา | `docker compose logs --since 24h scheduler \| grep -v "HTTP 200"` | ไม่มีบรรทัดผิดพลาด |
| ซ้อมกู้คืน | `sh restore-drill.sh` | จำนวนแถวใกล้เคียงฐานข้อมูลจริง |

## 12. อีเมล — ตอนนี้ปิดไว้

**ตัดสินใจ 11 ธ.ค. 2026: ยังไม่ใช้อีเมล** เว้น `RESEND_API_KEY` ว่างไว้ ระบบปิดอีเมลทั้งหมดเอง:
- หน้าใบเสนอราคาไม่มีปุ่ม "ส่งอีเมล" ฝ่ายขายดาวน์โหลด PDF ส่งเอง แล้วกด "ส่งลูกค้าแล้ว"
- หน้า "ลืมรหัสผ่าน" บอกให้ติดต่อผู้ดูแล ผู้ดูแลตั้งรหัสผ่านชั่วคราวให้ในหน้าผู้ใช้
- คำขออนุมัติ ผลอนุมัติ และการเตือน แจ้งในระบบ (กระดิ่ง) และทาง LINE ถ้าเปิดใช้ (ข้อ 13) ไม่มีอีเมลสรุปวันจันทร์

วันที่จะเปิดใช้: ทำขั้นตอน Resend ใน [deploy-render.md ข้อ 4](deploy-render.md#4-อีเมล-resend--ตอนนี้ปิดไว้) ใส่ `RESEND_API_KEY` และ `MAIL_FROM` ใน `.env` แล้วรัน `docker compose up -d` ไม่ต้องติดตั้งใหม่

## 13. แจ้งเตือนทาง LINE

ผู้บริหารได้รับคำขออนุมัติราคาใหม่และการเตือนซ้ำ พนักงานขายได้รับผลการพิจารณา การอนุมัติยังต้องเปิดลิงก์แล้วกดในระบบ ใช้ LINE Official Account (OA) **ใหม่สำหรับใช้ภายใน** แยกจาก OA ที่คุยกับลูกค้า ทำหลังเปิด HTTPS แล้ว (ข้อ 5)

**เตรียม OA (ครั้งเดียว)**

1. สร้าง OA ใหม่ที่ [LINE Official Account Manager](https://manager.line.biz/) ด้วยบัญชีของบริษัท ไม่ใช้ LINE ส่วนตัวของพนักงาน
2. เลือก **OA ใหม่** → ตั้งค่า → Messaging API → เปิดใช้ แล้วเลือก Provider เป็นชื่อบริษัท (**เลือกแล้วเปลี่ยนไม่ได้**)
3. [LINE Developers Console](https://developers.line.biz/console/) → channel ของ OA นี้
   - แท็บ Basic settings: คัดลอก **Channel secret**
   - แท็บ Messaging API: ออก **Channel access token (long-lived)** ออกใหม่เมื่อไร ตัวเดิมใช้ไม่ได้ทันที
4. ใส่ทั้งสองค่าใน `.env` บนเครื่อง (`LINE_CHANNEL_SECRET`, `LINE_CHANNEL_ACCESS_TOKEN`) **ห้ามส่งทางแชตหรืออีเมล** แล้วรัน `docker compose up -d`
5. กลับไปที่แท็บ Messaging API → **Webhook URL** ใส่ `https://<APP_DOMAIN>/api/line/webhook` → Update → **Verify** ต้องขึ้น Success → เปิด **Use webhook** และ **Webhook redelivery** (LINE ส่งเหตุการณ์ซ้ำให้ ถ้าระบบกำลังรีสตาร์ทตอนนั้น)
6. LINE Official Account Manager → ตั้งค่าการตอบกลับ (Response settings) → **ปิดข้อความตอบกลับอัตโนมัติ** (Auto-reply) ไม่เช่นนั้นจะมีข้อความอัตโนมัติปนกับผลการเชื่อมบัญชี และแก้ข้อความทักทาย (Greeting message) เป็นเช่น "บัญชีนี้ใช้แจ้งเตือนภายใน กรุณาเชื่อมต่อในหน้าข้อมูลส่วนตัวของระบบใบเสนอราคา"

**เชื่อมบัญชี (แต่ละคนทำเอง)**: ระบบ → ข้อมูลส่วนตัว → แจ้งเตือนทาง LINE → เชื่อมต่อ LINE → (1) เพิ่ม OA เป็นเพื่อน (2) ส่งรหัสในแชต รหัสใช้ได้ครั้งเดียวภายใน 10 นาที

**ตรวจ**: แอดมิน → ตั้งค่า ต้องเห็นชื่อ OA จำนวนข้อความเดือนนี้ และรายชื่อผู้ที่เชื่อมต่อแล้ว จากนั้นลองขออนุมัติ 1 ใบ

ข้อควรรู้:
- แพ็กเกจฟรีส่งได้ 300 ข้อความต่อเดือน นับตาม **จำนวนผู้รับ** (คำขอ 1 ใบ ผู้บริหาร 3 คน = 3 ข้อความ) ข้อความตอบกลับตอนเชื่อมบัญชีไม่นับ
- โควตาหมดหรือ LINE ขัดข้อง: การอนุมัติและกระดิ่งทำงานตามปกติ ข้อความที่ส่งไม่ได้จะไม่ถูกส่งซ้ำ ดูสาเหตุด้วย `docker compose logs web | grep "\[line\]"`
- ปิดบัญชีผู้ใช้ในระบบแล้วจะหยุดส่งและยกเลิกการเชื่อมต่อของคนนั้นทันที
- เชื่อมผิดคนหรือโทรศัพท์หาย: แอดมินกดยกเลิกการเชื่อมต่อให้ได้ในหน้าตั้งค่า
- ปิดทั้งหมด: ลบสองค่านี้ใน `.env` แล้วรัน `docker compose up -d`

## 14. นำร่อง 1 บริษัท

1. แอดมินสร้างบริษัทนำร่อง ใส่รหัสบริษัท (ใช้ในเลขที่เอกสาร), โลโก้ และข้อมูลหัวกระดาษ
2. สร้างผู้ใช้ (พนักงานขาย ผู้บริหาร) ให้ผู้บริหาร/แอดมินตั้ง 2FA ให้ครบ พนักงานขายอัปโหลดลายเซ็น
3. นำเข้าลูกค้า สินค้า และวันที่ขายล่าสุดจาก Express ด้วยแม่แบบในระบบ จดเวลานำเข้าไฟล์ใหญ่บนเครื่องจริง
4. ตั้งเป้ายอดขายเดือนแรก
5. อบรม 1 รอบ แล้วใช้งานจริง 2–4 สัปดาห์ เก็บปัญหาและคำขอ จากนั้นจึงเปิดใช้งานบริษัทถัดไป

## ค่าตั้งค่าทั้งหมด

| ค่า | ตั้งที่ | หมายเหตุ |
|---|---|---|
| `APP_DOMAIN` | `.env` | ระบบสร้าง `APP_URL` และ `BETTER_AUTH_URL` = `https://<APP_DOMAIN>` ให้เอง |
| `POSTGRES_PASSWORD`, `BETTER_AUTH_SECRET`, `CRON_SECRET` | `.env` | `openssl rand -hex 32` คนละค่า |
| `SEED_ADMIN_EMAIL` | `.env` | ใช้ครั้งเดียวตอน seed |
| `RESEND_API_KEY`, `MAIL_FROM` | `.env` | เว้นว่าง = ปิดอีเมล |
| `LINE_CHANNEL_SECRET`, `LINE_CHANNEL_ACCESS_TOKEN` | `.env` | เว้นว่าง = ปิดแจ้งเตือนทาง LINE ต้องใส่ทั้งคู่ (ข้อ 13) |
| `DATABASE_URL`, `STORAGE_DIR`, `CLIENT_IP_HEADER` | `compose.yaml` | ไม่ต้องแก้ |
| `CHROME_PATH`, `PORT`, `NODE_ENV` | Dockerfile | ไม่ต้องตั้ง |
| `ALLOW_INCOMPLETE_ENV` | — | ใช้ทดสอบในเครื่องพัฒนาเท่านั้น **ห้ามตั้งบนเครื่องจริง** |
