# Serverga joylash (Linux VPS + Docker)

Ubuntu 22.04/24.04 uchun. Kamida 2 GB RAM (backend ma'lumotni xotirada ushlaydi, ishga tushishda ~20–60 s isitiladi).

## 1. Docker o'rnatish (agar yo'q bo'lsa)

```bash
docker --version || (curl -fsSL https://get.docker.com | sudo sh)
sudo usermod -aG docker $USER && newgrp docker
docker compose version          # v2.24+ bo'lishi kerak
```

## 2. Kodni serverga olish

Repo private. Ikki yo'l:

```bash
# a) git orqali (serverda GitHub deploy key yoki token sozlangan bo'lsa)
git clone git@github.com:<akkaunt>/<repo>.git risk && cd risk

# b) o'z kompyuteringizdan nusxalash (repo papkasidan, node_modules'siz)
git archive --format=tar.gz -o risk.tar.gz HEAD
scp risk.tar.gz user@<IP>:~ && ssh user@<IP> 'mkdir -p risk && tar -xzf risk.tar.gz -C risk'
```

## 3. Ishga tushirish

```bash
cd ~/risk
cp .env.example .env            # ixtiyoriy: WEB_PORT, RISK_MASK_SALT
docker compose up -d --build
docker compose ps               # api: healthy, web: running
```

80-port yopiq bo'lsa: `sudo ufw allow 80/tcp`.

## 4. Tekshirish

```bash
curl -s http://<IP>/api/health  # {"status":"ok",...}
```

Brauzerda: `http://<IP>/` (bosh sahifa, xarita, navbat ochilishi kerak).

## 5. Yangilash

```bash
cd ~/risk
git pull                        # yoki 2-b qadamdagi arxivni qayta yuklang
docker compose up -d --build
docker image prune -f           # eski image'larni tozalash
```

Inspektor qarorlari va komissiya xabarlari `risk_state` volume'ida saqlanadi, yangilashda o'chmaydi.
Demo holatini tozalash: `docker compose exec api rm -f /srv/state/state.json`.

## 6. Loglar va boshqaruv

```bash
docker compose logs -f api      # backend (isitish: "warm-up done in ... s")
docker compose logs -f web      # nginx
docker compose restart api
docker compose down             # to'xtatish (volume saqlanadi)
```

## Muhim: sayt ochiq

Sayt parolsiz ochiq: kimda havola bo'lsa, inspektor ekranlari, firma nomlari va risk ballarini ko'ra oladi, qaror va
komissiya xabarlarini ham yoza oladi (`/api/admin/reload` ham himoyalanmagan). Shuning uchun havolani faqat
hakamlar va jamoa bilan ulashing, ijtimoiy tarmoqlarga qo'ymang. Ochiq (keng auditoriya) namoyishda ilovadagi
**"Demo niqobi"** rejimini yoqing, shunda yuridik shaxs nomlari ham yashiriladi. Xakatondan keyin serverni to'xtating
(`docker compose down`) yoki kirishni cheklang.
