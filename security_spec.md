# Security Specification — TURI TUKAN (Payload-First TDD)

## 1. Data Invariants

1. **Identity & Privilege Integrity**: Pengguna non-admin tidak pernah bisa menetapkan `role` menjadi `admin`, `guru`, atau `orang_tua` saat membuat profil sendiri di `/users/{userId}` ataupun mengubahnya saat update.
2. **PII Isolation**: Alamat `email` dan `phone` dipisahkan ke `/users/{userId}/private/contact` dan hanya boleh dibaca oleh pemilik akun (`request.auth.uid == userId`) atau Admin terverifikasi.
3. **One Main Report Per Student Per Day (BR-02)**: ID dokumen laporan utama menggunakan format deterministik `${studentUid}_${activityDate}` sehingga tidak dapat diduplikasi untuk siswa dan tanggal yang sama.
4. **Story Required on Submission (BR-04)**: Laporan dengan status `submitted` wajib memiliki `story` minimal 10 karakter dan maksimal 1500 karakter.
5. **Class Boundary Enforcement (BR-05)**: Guru hanya dapat membaca (`get`/`list`) dan memverifikasi laporan dari `classId` yang tercantum dalam `teacherClassIds` miliknya.
6. **Mandatory Note on Revision (BR-06)**: Guru yang mengembalikan laporan dengan status `revision` wajib menyertakan `latestTeacherNote` minimal 5 karakter.
7. **Parent Access Boundary**: Orang tua hanya dapat membaca laporan dan memberi konfirmasi pendampingan untuk `studentUid` yang tercantum dalam `linkedStudentIds` miliknya.
8. **Archive Over Hard Delete (BR-07)**: Pengguna non-admin tidak diizinkan menghapus tema (`kindness_themes`), laporan yang telah disetujui, maupun akun pengguna secara permanen.
9. **Terminal State Lock**: Laporan dengan status `approved` tidak dapat dikembalikan atau diubah isinya oleh siswa atau guru.
10. **Strict Timestamps & Size Limits**: Seluruh field string memiliki batas panjang dan seluruh field `createdAt`/`updatedAt`/`verifiedAt` diverifikasi menggunakan `request.time`.

## 2. The "Dirty Dozen" Attack Payloads

1. **Self-Assigned Admin**: User baru mengirim `{ "uid": "u1", "fullName": "Budi", "role": "admin", "isActive": true }` ke `/users/u1` → `PERMISSION_DENIED`.
2. **Role Escalation Update**: Siswa mengubah `{ "role": "guru" }` pada `/users/u1` → `PERMISSION_DENIED`.
3. **Shadow Field Injection**: Siswa mengirim `{ ..., "isVerified": true }` ke `/kindness_reports/u1_2026-12-19` → `PERMISSION_DENIED`.
4. **Email Spoofing Admin**: Token dengan `email: "rentricha@gmail.com"` namun `email_verified: false` mencoba menulis `/school_settings/main` → `PERMISSION_DENIED`.
5. **PII Snooping**: User `u2` membaca `/users/u1/private/contact` → `PERMISSION_DENIED`.
6. **Duplicate / Spoofed Report ID**: Siswa `u1` membuat dokumen `/kindness_reports/fake_id` atau `/kindness_reports/u2_2026-12-19` → `PERMISSION_DENIED`.
7. **Empty Story Submission (BR-04)**: Siswa mengirim status `submitted` dengan `story: ""` → `PERMISSION_DENIED`.
8. **Cross-Class Verification (BR-05)**: Guru kelas `class_iv_a` mencoba update laporan milik siswa `class_iv_b` → `PERMISSION_DENIED`.
9. **Blank Revision Note (BR-06)**: Guru mengirim `status: "revision"` dengan `latestTeacherNote: ""` → `PERMISSION_DENIED`.
10. **Terminal State Tampering**: Siswa mencoba mengubah `story` pada laporan yang sudah berstatus `approved` → `PERMISSION_DENIED`.
11. **ID Poisoning**: Penyerang membuat dokumen dengan ID 1500 karakter di `/kindness_reports/<1500 chars>` → `PERMISSION_DENIED`.
12. **Blanket List Query Scraping**: User non-admin melakukan query seluruh `/kindness_reports` tanpa filter `studentUid` / `classId` yang sah → `PERMISSION_DENIED`.
