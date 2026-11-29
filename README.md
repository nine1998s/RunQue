# TikTok Live Gift & Payment Queue Service

ระบบจัดลำดับคิวอัตโนมัติสำหรับ **TikTok Live Studio** รองรับทั้งของขวัญ TikTok Live, การโอนชำระผ่าน PromptPay QR Banking (พร้อมตรวจสลิปและเรียงคิวตามราคา) และระบบคิวฟรี (1 ครั้ง/Live)

## ฟีเจอร์หลัก
- **Admin Dashboard (`/`)**: เชื่อมต่อห้องไลฟ์ TikTok, กดรันคิวถัดไป/ข้ามคิว, จัดการแพคเกจรายวัน, ตรวจสลิป, จัดการคิวฟรี
- **Studio Overlay (`/overlay`)**: หน้าแสดงผลโปร่งใสสำหรับใส่ใน TikTok Live Studio (`Add Source → Link`) รองรับ Mobile / Tablet / Desktop
- **Viewer Payment (`/pay`)**: หน้าสำหรับคนดูเลือกแพคเกจ, สแกน PromptPay QR Code ตามยอด, และแนบสลิปเพื่อเข้าคิวอัตโนมัติ

## การใช้งานบนเครื่อง (Local)
```bash
npm install
npm start
```
เปิดเบราว์เซอร์ไปที่ `http://localhost:3000`

## การ Deploy ขึ้น Cloud ผ่าน GitHub
> **หมายเหตุ**: GitHub Pages รองรับเฉพาะเว็บสถิต (Static) เท่านั้น ไม่สามารถรัน Node.js + Socket.IO ได้ แต่สามารถ Push โค้ดขึ้น GitHub แล้วเชื่อมต่อไป Deploy บน **Render** หรือ **Railway** ได้ทันที

1. **Push โค้ดขึ้น GitHub**:
   ```bash
   git init
   git add .
   git commit -m "Initial commit: TikTok Live Queue Service"
   git branch -M main
   git remote add origin https://github.com/<USERNAME>/<REPO_NAME>.git
   git push -u origin main
   ```
2. **Deploy จาก GitHub ไป Render (หรือ Railway)**:
   - สมัคร/ล็อกอินที่ [render.com](https://render.com) หรือ [railway.app](https://railway.app)
   - เลือก **New Web Service** → เชื่อมต่อ GitHub Repository นี้
   - ตั้งค่า:
     - **Build Command**: `npm install`
     - **Start Command**: `npm start`
   - เมื่อ Deploy เสร็จ จะได้ลิงก์สาธารณะ `https://your-app.onrender.com`
     - หน้า Admin: `https://your-app.onrender.com/`
     - หน้าชำระเงินให้คนดู: `https://your-app.onrender.com/pay`
     - หน้า Overlay ใส่ใน TikTok Live Studio: `https://your-app.onrender.com/overlay`
