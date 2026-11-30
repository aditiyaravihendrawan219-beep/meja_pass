INSERT OR IGNORE INTO settings (id, store_name, wa_footer, admin_reg_token, force_takeaway)
VALUES (1, 'MEJAPASS Cafe & Eatery', 'Terima kasih telah berkunjung! Selamat menikmati hidangan Anda.', 'MEJAPASS-2026', 0);

-- Meja 01 s/d 30
WITH RECURSIVE seq(n) AS (
    SELECT 1
    UNION ALL
    SELECT n + 1 FROM seq WHERE n < 30
)
INSERT OR IGNORE INTO tables (table_code, table_number, status)
SELECT
    'M' || printf('%02d', n),
    n,
    CASE WHEN n IN (2, 7) THEN 'occupied' ELSE 'empty' END
FROM seq;

INSERT OR IGNORE INTO menu_items (id, name, category, price, is_available, image_url) VALUES
-- Kategori Makanan (sesuai folder MENU > Makanan)
(1, 'Cah Kangkung', 'Makanan', 10000, 1, ''),
(2, 'Lontong Sayur', 'Makanan', 12000, 1, ''),
(3, 'Mie Godog', 'Makanan', 12000, 1, ''),
(4, 'Nasi Goreng', 'Makanan', 12000, 1, ''),
(5, 'Nasi Goreng Sate', 'Makanan', 15000, 1, ''),
(6, 'Nasi Kuning', 'Makanan', 13000, 1, ''),
(7, 'Nasi Pecel', 'Makanan', 12000, 1, ''),
(8, 'Rawon', 'Makanan', 18000, 1, ''),
(9, 'Sate Ayam', 'Makanan', 15000, 1, ''),

-- Kategori Cemilan (sesuai folder MENU > Cemilan)
(11, 'Cemilan Pasar', 'Cemilan', 10000, 1, ''),
(12, 'Cireng', 'Cemilan', 8000, 1, ''),
(13, 'Klepon', 'Cemilan', 8000, 1, ''),
(14, 'Mendoan', 'Cemilan', 8000, 1, ''),
(15, 'Pastel', 'Cemilan', 10000, 1, ''),
(16, 'Pempek', 'Cemilan', 12000, 1, ''),

-- Kategori Minuman (sesuai folder MENU > Minuman)
(17, 'Cendol Dawet', 'Minuman', 8000, 1, ''),
(18, 'Cofe', 'Minuman', 8000, 1, ''),
(19, 'Es Coklat', 'Minuman', 8000, 1, ''),
(20, 'Es Jeruk', 'Minuman', 6000, 1, ''),
(21, 'Es Teh', 'Minuman', 5000, 1, ''),
(22, 'Jus Buah Bit', 'Minuman', 10000, 1, ''),
(23, 'Mineral Water', 'Minuman', 4000, 1, ''),
(24, 'Rempah Dingin', 'Minuman', 8000, 1, ''),
(25, 'Rempah Hangat', 'Minuman', 8000, 1, ''),
(26, 'Sirup Nanas', 'Minuman', 7000, 1, '');

INSERT OR IGNORE INTO orders (
    id, invoice_code, barcode_code, table_number, order_type, bill_mode,
    customer_name, customer_wa, payment_method, payment_status, kitchen_status, is_addon, total_amount
) VALUES
(1, 'INV-20261129-101', 'MP-INV-101', 2, 'dine_in', 'single',
 'Salwa', '6281234567890', 'kasir', 'pending', 'queued', 0, 12000),
(2, 'INV-20261129-102', 'MP-INV-102', 7, 'dine_in', 'split',
 'Rafi', '6281298765432', 'qris', 'paid', 'cooking', 0, 17000);

INSERT OR IGNORE INTO order_items (id, order_id, menu_id, item_name, unit_price, qty, note, split_person, is_addon) VALUES
(1, 1, 4, 'Nasi Goreng', 12000, 1, 'Pedas sedang', 'Salwa', 0),
(2, 2, 4, 'Nasi Goreng', 12000, 1, 'Tidak terlalu asin', 'Rafi', 0),
(3, 2, 21, 'Es Teh', 5000, 1, 'Es sedikit', 'Tania', 0);