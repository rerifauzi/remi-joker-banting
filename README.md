# Remi Joker Banting

Permainan kartu Remi Joker Banting (4 pemain) dengan mode **lawan komputer** dan **online**.

- `public/index.html` — game (tampilan + aturan).
- `server.js` — server online: meja dengan kode 4 huruf, kursi kosong diisi komputer,
  aturan dijalankan di server sehingga kartu lawan tidak terlihat.

## Pasang di server (Ubuntu)

```bash
git clone https://github.com/rerifauzi/remi-joker-banting /opt/remi-joker-banting
bash /opt/remi-joker-banting/pasang.sh
```

Game bisa dibuka di `http://ALAMAT-IP-SERVER:8080`.

## Memperbarui

```bash
bash /opt/remi-joker-banting/perbarui.sh
```
