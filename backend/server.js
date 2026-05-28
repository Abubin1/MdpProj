const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const db = require('./db');
const path = require('path');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// ========== НАСТРОЙКИ ==========
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, '../frontend')));

app.use(session({
    secret: process.env.SESSION_SECRET || 'my_super_secret_key_2024',
    resave: false,
    saveUninitialized: false,
    cookie: {
        maxAge: 1000 * 60 * 60 * 24,
        httpOnly: true,
        sameSite: 'lax'
    }
}));

// ========== ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ ==========
function cleanPhone(phone) {
    return phone.replace(/[\s\-\(\)]/g, '');
}

function validatePhone(phone) {
    const cleaned = cleanPhone(phone);
    const phoneRegex = /^(\+7|8|9)?\d{10}$/;
    return phoneRegex.test(cleaned);
}

function validateEmail(email) {
    return /^[^\s@]+@([^\s@]+\.)+[^\s@]+$/.test(email);
}

function validateName(name) {
    return name && name.trim().length >= 2 && name.trim().length <= 100;
}

function isValidBirthDate(birthDate) {
    if (!birthDate) return false;
    const birth = new Date(birthDate);
    const today = new Date();
    return birth <= today;
}

// ========== РЕГИСТРАЦИЯ ==========
app.post('/api/register', async (req, res) => {
    try {
        const { email, phone, name, birth_date, city, password } = req.body;

        const errors = [];
        
        if (!email) errors.push('Email обязателен');
        else if (!validateEmail(email)) errors.push('Неверный формат email');
        
        if (!phone) errors.push('Телефон обязателен');
        else if (!validatePhone(phone)) errors.push('Неверный формат телефона');
        
        if (!name) errors.push('Имя обязательно');
        else if (!validateName(name)) errors.push('Имя должно быть от 2 до 100 символов');
        
        if (!birth_date) errors.push('Дата рождения обязательна');
        else if (!isValidBirthDate(birth_date)) errors.push('Дата рождения не может быть в будущем');
        
        if (!city) errors.push('Город обязателен');
        else if (city.trim().length < 2) errors.push('Город не менее 2 символов');
        
        if (!password) errors.push('Пароль обязателен');
        else if (password.length < 4) errors.push('Пароль не менее 4 символов');
        
        if (errors.length > 0) {
            return res.status(400).json({ error: errors.join(', ') });
        }

        const cleanedPhone = cleanPhone(phone);
        const cleanedEmail = email.toLowerCase().trim();
        
        const [existing] = await db.query(
            'SELECT id FROM users WHERE email = ? OR phone = ?',
            [cleanedEmail, cleanedPhone]
        );

        if (existing.length > 0) {
            return res.status(400).json({ error: 'Email или телефон уже зарегистрированы' });
        }

        const passwordHash = await bcrypt.hash(password, 10);

        const [result] = await db.query(
            `INSERT INTO users (email, phone, name, birth_date, city, password_hash, rating, role, registration_date)
             VALUES (?, ?, ?, ?, ?, ?, 0.00, 'user', NOW())`,
            [cleanedEmail, cleanedPhone, name.trim(), birth_date, city.trim(), passwordHash]
        );

        req.session.userId = result.insertId;
        req.session.userEmail = cleanedEmail;
        req.session.userName = name.trim();
        req.session.userRole = 'user';

        res.status(201).json({
            success: true,
            message: 'Регистрация успешна!',
            user: { 
                id: result.insertId, 
                name: name.trim(), 
                email: cleanedEmail,
                phone: cleanedPhone,
                role: 'user'
            }
        });

    } catch (error) {
        console.error('Ошибка регистрации:', error);
        res.status(500).json({ error: 'Ошибка сервера при регистрации' });
    }
});
// ========== ГОРОДА ==========
const fs = require('fs');

let citiesCache = null;

function parseCSVtoCities() {
    try {
        const csvPath = path.join(__dirname, 'cities.csv');
        
        if (!fs.existsSync(csvPath)) {
            console.error('Файл cities.csv не найден в папке backend');
            return null;
        }
        
        const csvContent = fs.readFileSync(csvPath, 'utf8');
        const lines = csvContent.split('\n');
        
        const cities = [];
        
        // Пропускаем заголовок (
        for (let i = 1; i < lines.length; i++) {
            const line = lines[i].trim();
            if (!line) continue;
            
            // Разделяем по запятой
            const parts = line.split(',');
            
            if (parts.length >= 1) {
                // Название города - первая колонка 
                let cityName = parts[0]?.trim();
                if (cityName) {
                    cities.push(cityName);
                }
            }
        }
        
        // Убираем дубликаты и сортируем
        const uniqueCities = [...new Set(cities)].sort();
        
        console.log(`✅ Загружено ${uniqueCities.length} городов из CSV`);
        return uniqueCities;
        
    } catch (error) {
        console.error('Ошибка чтения cities.csv:', error);
        return null;
    }
}

async function loadCities() {
    if (citiesCache) return citiesCache;
    
    const csvCities = parseCSVtoCities();
    
    if (csvCities && csvCities.length > 0) {
        citiesCache = csvCities;
        return citiesCache;
    }
    
 
    console.warn('Используется резервный список городов');
    citiesCache = [
        'Москва', 'Санкт-Петербург', 'Новосибирск', 'Екатеринбург', 'Казань',
        'Нижний Новгород', 'Красноярск', 'Челябинск', 'Уфа', 'Самара'
    ];
    return citiesCache;
}

app.get('/api/cities', async (req, res) => {
    const search = req.query.search || '';
    if (search.length < 2) {
        return res.json([]);
    }
    
    const cities = await loadCities();
    const filtered = cities
        .filter(city => city.toLowerCase().startsWith(search.toLowerCase()))
        .slice(0, 15);
    
    res.json(filtered);
});

// ========== ВХОД ==========
app.post('/api/login', async (req, res) => {
    try {
        const { login, password } = req.body;
        
        if (!login || !password) {
            return res.status(400).json({ error: 'Введите email/телефон и пароль' });
        }

        let query = '';
        let param = '';

        if (validateEmail(login)) {
            query = 'SELECT * FROM users WHERE email = ?';
            param = login.toLowerCase().trim();
        } else {
            const cleanedPhone = cleanPhone(login);
            if (!validatePhone(cleanedPhone)) {
                return res.status(400).json({ error: 'Неверный формат телефона или email' });
            }
            query = 'SELECT * FROM users WHERE phone = ?';
            param = cleanedPhone;
        }

        const [users] = await db.query(query, [param]);

        if (users.length === 0) {
            return res.status(401).json({ error: 'Неверный email/телефон или пароль' });
        }

        const user = users[0];

        if (user.is_blocked) {
            return res.status(403).json({ 
                error: `Аккаунт заблокирован. Причина: ${user.block_reason || 'не указана'}` 
            });
        }

        const isValid = await bcrypt.compare(password, user.password_hash);
        if (!isValid) {
            return res.status(401).json({ error: 'Неверный email/телефон или пароль' });
        }

        req.session.userId = user.id;
        req.session.userEmail = user.email;
        req.session.userName = user.name;
        req.session.userPhone = user.phone;
        req.session.userRole = user.role;

        res.json({
            success: true,
            message: 'Вход выполнен успешно!',
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                phone: user.phone,
                city: user.city,
                role: user.role,
                rating: user.rating
            }
        });

    } catch (error) {
        console.error('Ошибка входа:', error);
        res.status(500).json({ error: 'Ошибка сервера при входе' });
    }
});

// ========== ПРОВЕРКА СЕССИИ ==========
app.get('/api/me', async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.json({ isAuthenticated: false });
        }

        const [users] = await db.query(
            `SELECT id, name, email, phone, city, role, rating, about 
             FROM users WHERE id = ? AND is_blocked = FALSE`,
            [req.session.userId]
        );

        if (users.length === 0) {
            req.session.destroy();
            return res.json({ isAuthenticated: false });
        }

        res.json({
            isAuthenticated: true,
            user: users[0]
        });

    } catch (error) {
        console.error('Ошибка проверки авторизации:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// ========== ВЫХОД ==========
app.post('/api/logout', (req, res) => {
    req.session.destroy((err) => {
        if (err) {
            return res.status(500).json({ error: 'Ошибка при выходе' });
        }
        res.json({ success: true, message: 'Вы вышли из системы' });
    });
});

// ========== МЕРОПРИЯТИЯ ==========
app.get('/api/events', async (req, res) => {
    try {
        const [events] = await db.query(`
            SELECT e.*, 
                   u.name as organizer_name, 
                   c.name as category_name,
                   (SELECT COUNT(*) FROM event_participants ep 
                    WHERE ep.event_id = e.id AND ep.status_id = 2) as current_participants,
                   (SELECT GROUP_CONCAT(DISTINCT tag SEPARATOR ',') FROM event_tags 
                    WHERE event_id = e.id) as tags_csv
            FROM events e
            JOIN users u ON e.organizer_id = u.id
            JOIN categories c ON e.category_id = c.id
            WHERE e.status_id = 1
            ORDER BY e.datetime ASC
            LIMIT 50
        `);
        
        // строка тегов в массив
        const eventsWithTags = events.map(event => {
            let tags = [];
            if (event.tags_csv) {
                tags = event.tags_csv.split(',').filter(t => t);
            }
            delete event.tags_csv;
            event.tags = tags;
            return event;
        });
        
        res.json(eventsWithTags);
    } catch (error) {
        console.error('Ошибка:', error);
        res.status(500).json({ error: 'Ошибка загрузки мероприятий' });
    }
});

app.get('/api/categories', async (req, res) => {
    try {
        const [categories] = await db.query('SELECT * FROM categories ORDER BY name');
        res.json(categories);
    } catch (error) {
        res.json([]);
    }
});

// ========== СОЗДАНИЕ МЕРОПРИЯТИЯ ==========
app.post('/api/events', async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.status(401).json({ error: 'Необходимо авторизоваться' });
        }

        const {
            title, category_id, city, location,
            datetime, max_people, price_range,
            age_restriction, description, tags
        } = req.body;

        // Валидация
        const errors = [];
        if (!title || title.length < 3) errors.push('Название не менее 3 символов');
        if (!category_id) errors.push('Выберите категорию');
        if (!city || city.length < 2) errors.push('Укажите город');
        if (!location) errors.push('Укажите место проведения');
        if (!datetime) errors.push('Укажите дату и время');
        if (!max_people || max_people < 1) errors.push('Укажите максимальное количество участников');
        
        if (new Date(datetime) < new Date()) {
            errors.push('Дата мероприятия не может быть в прошлом');
        }

        if (errors.length > 0) {
            return res.status(400).json({ error: errors.join(', ') });
        }

        const [result] = await db.query(`
            INSERT INTO events 
            (organizer_id, title, category_id, city, location, datetime, 
             max_people, price_range, age_restriction, description, status_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NOW())
        `, [req.session.userId, title, category_id, city, location, datetime, 
            max_people, price_range || null, age_restriction || null, description || null]);
        
        const eventId = result.insertId;
        
        // Добавляем теги 
        if (tags && tags.length > 0) {
            // Убираем дубликаты тегов 
            const uniqueTags = [...new Map(tags.map(tag => [tag.trim().toLowerCase(), tag.trim()])).values()];
            // Берём максимум 5 тегов
            const tagsToInsert = uniqueTags.slice(0, 5);
            
            for (const tag of tagsToInsert) {
                await db.query(
                    'INSERT INTO event_tags (event_id, tag) VALUES (?, ?)',
                    [eventId, tag.toLowerCase()]
                );
            }
        }
        
        res.status(201).json({
            success: true,
            message: 'Мероприятие создано!',
            eventId: eventId
        });
        
    } catch (error) {
        console.error('Ошибка создания мероприятия:', error);
        res.status(500).json({ error: 'Ошибка создания мероприятия' });
    }
});
// ========== ОБНОВИТЬ МЕРОПРИЯТИЕ ==========
app.put('/api/events/:id', async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.status(401).json({ error: 'Необходимо авторизоваться' });
        }
        
        const eventId = req.params.id;
        
        const [event] = await db.query(
            'SELECT organizer_id, status_id FROM events WHERE id = ?',
            [eventId]
        );
        
        if (event.length === 0) {
            return res.status(404).json({ error: 'Мероприятие не найдено' });
        }
        
        if (event[0].organizer_id !== req.session.userId) {
            return res.status(403).json({ error: 'Только организатор может редактировать мероприятие' });
        }
        
        const {
            title, category_id, city, location,
            datetime, max_people, price_range,
            age_restriction, description, tags
        } = req.body;
        
        const errors = [];
        if (!title || title.length < 3) errors.push('Название не менее 3 символов');
        if (!category_id) errors.push('Выберите категорию');
        if (!city || city.length < 2) errors.push('Укажите город');
        if (!location) errors.push('Укажите место проведения');
        if (!datetime) errors.push('Укажите дату и время');
        if (!max_people || max_people < 1) errors.push('Укажите максимальное количество участников');
        
        if (new Date(datetime) < new Date()) {
            errors.push('Дата мероприятия не может быть в прошлом');
        }
        
        if (errors.length > 0) {
            return res.status(400).json({ error: errors.join(', ') });
        }
        
        await db.query(`
            UPDATE events SET
                title = ?, category_id = ?, city = ?, location = ?,
                datetime = ?, max_people = ?, price_range = ?,
                age_restriction = ?, description = ?
            WHERE id = ?
        `, [title, category_id, city, location, datetime, max_people, 
            price_range || null, age_restriction || null, description || null, eventId]);
        
        // Обновляем теги (удаляем старые, добавляем новые с уникальными)
        await db.query('DELETE FROM event_tags WHERE event_id = ?', [eventId]);
        
        if (tags && tags.length > 0) {
            const uniqueTags = [...new Map(tags.map(tag => [tag.trim().toLowerCase(), tag.trim()])).values()];
            const tagsToInsert = uniqueTags.slice(0, 5);
            
            for (const tag of tagsToInsert) {
                await db.query(
                    'INSERT INTO event_tags (event_id, tag) VALUES (?, ?)',
                    [eventId, tag.toLowerCase()]
                );
            }
        }
        
        res.json({ success: true, message: 'Мероприятие обновлено' });
        
    } catch (error) {
        console.error('Ошибка обновления:', error);
        res.status(500).json({ error: 'Ошибка обновления мероприятия' });
    }
});

// ========== ЗАВЕРШИТЬ МЕРОПРИЯТИЕ (только организатор) ==========
app.put('/api/events/:id/complete', async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.status(401).json({ error: 'Необходимо авторизоваться' });
        }
        
        const eventId = req.params.id;
        
        // Проверяем, что пользователь - организатор
        const [event] = await db.query(
            'SELECT organizer_id, status_id FROM events WHERE id = ?',
            [eventId]
        );
        
        if (event.length === 0) {
            return res.status(404).json({ error: 'Мероприятие не найдено' });
        }
        
        if (event[0].organizer_id !== req.session.userId) {
            return res.status(403).json({ error: 'Только организатор может завершить мероприятие' });
        }
        
        // Получаем статус "completed"
        const [completedStatus] = await db.query(
            "SELECT id FROM event_statuses WHERE name = 'completed'"
        );
        
        if (completedStatus.length === 0) {
            return res.status(500).json({ error: 'Статус не найден' });
        }
        
        await db.query(
            'UPDATE events SET status_id = ? WHERE id = ?',
            [completedStatus[0].id, eventId]
        );
        
        res.json({ success: true, message: 'Мероприятие завершено' });
        
    } catch (error) {
        console.error('Ошибка завершения:', error);
        res.status(500).json({ error: 'Ошибка завершения мероприятия' });
    }
});

// ========== ОТМЕНИТЬ МЕРОПРИЯТИЕ ==========
app.put('/api/events/:id/cancel', async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.status(401).json({ error: 'Необходимо авторизоваться' });
        }
        
        const eventId = req.params.id;
        
        const [event] = await db.query(
            'SELECT organizer_id FROM events WHERE id = ?',
            [eventId]
        );
        
        if (event.length === 0) {
            return res.status(404).json({ error: 'Мероприятие не найдено' });
        }
        
        if (event[0].organizer_id !== req.session.userId) {
            return res.status(403).json({ error: 'Только организатор может отменить мероприятие' });
        }
        
        const [cancelledStatus] = await db.query(
            "SELECT id FROM event_statuses WHERE name = 'cancelled'"
        );
        
        if (cancelledStatus.length === 0) {
            return res.status(500).json({ error: 'Статус не найден' });
        }
        
        await db.query(
            'UPDATE events SET status_id = ? WHERE id = ?',
            [cancelledStatus[0].id, eventId]
        );
        
        res.json({ success: true, message: 'Мероприятие отменено' });
        
    } catch (error) {
        console.error('Ошибка отмены:', error);
        res.status(500).json({ error: 'Ошибка отмены мероприятия' });
    }
});

// Вспомогательная функция для получения имени статуса
async function getStatusName(statusId) {
    const [result] = await db.query('SELECT name FROM event_statuses WHERE id = ?', [statusId]);
    return result.length > 0 ? result[0].name : 'unknown';
}
// ========== ПОЛУЧИТЬ МЕРОПРИЯТИЕ С ДЕТАЛЯМИ ==========
app.get('/api/events/:id', async (req, res) => {
    try {
        const eventId = req.params.id;
        
        const [events] = await db.query(`
            SELECT e.*, 
                   u.id as organizer_id, u.name as organizer_name, u.rating as organizer_rating,
                   c.name as category_name, c.id as category_id,
                   es.name as status_name
            FROM events e
            JOIN users u ON e.organizer_id = u.id
            JOIN categories c ON e.category_id = c.id
            JOIN event_statuses es ON e.status_id = es.id
            WHERE e.id = ?
        `, [eventId]);
        
        if (events.length === 0) {
            return res.status(404).json({ error: 'Мероприятие не найдено' });
        }
        
        const event = events[0];
        
        // Получаем теги
        const [tags] = await db.query('SELECT tag FROM event_tags WHERE event_id = ?', [eventId]);
        event.tags = tags.map(t => t.tag);
        
        // Получаем участников (исправленный запрос без CROSS JOIN)
        const [participants] = await db.query(`
            SELECT u.id, u.name, u.rating, ps.name as status, 
                   CASE WHEN u.id = ? THEN true ELSE false END as is_organizer
            FROM event_participants ep
            JOIN users u ON ep.user_id = u.id
            JOIN participant_statuses ps ON ep.status_id = ps.id
            WHERE ep.event_id = ?
        `, [event.organizer_id, eventId]);
        
        event.participants = participants;
        
        // Считаем количество участников (одобренных)
        const [approvedCount] = await db.query(`
            SELECT COUNT(*) as count FROM event_participants 
            WHERE event_id = ? AND status_id = 2
        `, [eventId]);
        event.current_participants = approvedCount[0].count;
        
        // Проверяем, подан ли текущим пользователем запрос
        if (req.session.userId) {
            const [request] = await db.query(`
                SELECT status_id FROM event_participants 
                WHERE event_id = ? AND user_id = ?
            `, [eventId, req.session.userId]);
            event.user_request_status = request.length > 0 ? request[0].status_id : null;
        }
        
        res.json(event);
        
    } catch (error) {
        console.error('Ошибка получения мероприятия:', error);
        res.status(500).json({ error: 'Ошибка загрузки мероприятия' });
    }
});
// Получаме мероприятяи к которым относимся
app.get('/api/my-events', async (req, res) => {
    try {
        const userId = req.query.userId;
        const role = req.query.role; // organizer, participant, completed
        
        if (!userId || !role) {
            return res.status(400).json({ error: 'Не хватает параметров' });
        }
        
        let query = '';
        
        if (role === 'organizer') {
            query = `
                SELECT e.*, 
                       u.name as organizer_name, 
                       c.name as category_name,
                       (SELECT COUNT(*) FROM event_participants ep WHERE ep.event_id = e.id AND ep.status_id = 2) as current_participants,
                       es.name as status_name
                FROM events e
                JOIN users u ON e.organizer_id = u.id
                JOIN categories c ON e.category_id = c.id
                JOIN event_statuses es ON e.status_id = es.id
                WHERE e.organizer_id = ? AND e.status_id = 1
                ORDER BY e.datetime ASC
            `;
        } else if (role === 'participant') {
            query = `
                SELECT e.*, 
                       u.name as organizer_name, 
                       c.name as category_name,
                       (SELECT COUNT(*) FROM event_participants ep2 WHERE ep2.event_id = e.id AND ep2.status_id = 2) as current_participants,
                       es.name as status_name
                FROM event_participants ep
                JOIN events e ON ep.event_id = e.id
                JOIN users u ON e.organizer_id = u.id
                JOIN categories c ON e.category_id = c.id
                JOIN event_statuses es ON e.status_id = es.id
                WHERE ep.user_id = ? AND ep.status_id = 2 AND e.status_id = 1
                ORDER BY e.datetime ASC
            `;
        } else if (role === 'completed') {
            query = `
                SELECT e.*, 
                       u.name as organizer_name, 
                       c.name as category_name,
                       (SELECT COUNT(*) FROM event_participants ep2 WHERE ep2.event_id = e.id AND ep2.status_id = 2) as current_participants,
                       es.name as status_name
                FROM events e
                JOIN users u ON e.organizer_id = u.id
                JOIN categories c ON e.category_id = c.id
                JOIN event_statuses es ON e.status_id = es.id
                WHERE (e.organizer_id = ? OR e.id IN (
                    SELECT event_id FROM event_participants WHERE user_id = ? AND status_id = 2
                )) AND e.status_id IN (2, 3)
                ORDER BY e.datetime DESC
            `;
        } else {
            return res.status(400).json({ error: 'Неверный параметр role' });
        }
        
        const [events] = await db.query(query, role === 'completed' ? [userId, userId] : [userId]);
        res.json(events);
        
    } catch (error) {
        console.error('Ошибка /api/my-events:', error);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});
// ========== ПОДАТЬ ЗАЯВКУ НА УЧАСТИЕ ==========
app.post('/api/events/:id/join', async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.status(401).json({ error: 'Необходимо авторизоваться' });
        }
        
        const eventId = req.params.id;
        const userId = req.session.userId;
        
        // Проверяем, не организатор ли
        const [event] = await db.query('SELECT organizer_id FROM events WHERE id = ?', [eventId]);
        if (event.length === 0) {
            return res.status(404).json({ error: 'Мероприятие не найдено' });
        }
        
        if (event[0].organizer_id === userId) {
            return res.status(400).json({ error: 'Вы организатор мероприятия' });
        }
        
        // Проверяем, не подал ли уже заявку
        const [existing] = await db.query(
            'SELECT * FROM event_participants WHERE event_id = ? AND user_id = ?',
            [eventId, userId]
        );
        
        if (existing.length > 0) {
            return res.status(400).json({ error: 'Вы уже подали заявку' });
        }
        
        // Подаём заявку со статусом 'pending' (1)
        await db.query(
            'INSERT INTO event_participants (event_id, user_id, status_id, joined_at) VALUES (?, ?, 1, NOW())',
            [eventId, userId]
        );
        
        res.json({ success: true, message: 'Заявка подана' });
        
    } catch (error) {
        console.error('Ошибка:', error);
        res.status(500).json({ error: 'Ошибка при подаче заявки' });
    }
});

// ========== ПОДТВЕРДИТЬ/ОТКЛОНИТЬ ЗАЯВКУ (только организатор) ==========
app.put('/api/events/:eventId/participants/:userId', async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.status(401).json({ error: 'Необходимо авторизоваться' });
        }
        
        const { eventId, userId } = req.params;
        const { status } = req.body; // 'approved' или 'rejected'
        
        // Проверяем, что текущий пользователь - организатор
        const [event] = await db.query(
            'SELECT organizer_id, max_people FROM events WHERE id = ?',
            [eventId]
        );
        
        if (event.length === 0) {
            return res.status(404).json({ error: 'Мероприятие не найдено' });
        }
        
        if (event[0].organizer_id !== req.session.userId) {
            return res.status(403).json({ error: 'Только организатор может управлять заявками' });
        }
        
        // Получаем статус ID
        const [statusRow] = await db.query(
            'SELECT id FROM participant_statuses WHERE name = ?',
            [status]
        );
        
        if (statusRow.length === 0) {
            return res.status(400).json({ error: 'Неверный статус' });
        }
        
        // Если подтверждаем, проверяем лимит участников
        if (status === 'approved') {
            const [currentCount] = await db.query(
                'SELECT COUNT(*) as count FROM event_participants WHERE event_id = ? AND status_id = 2',
                [eventId]
            );
            
            if (currentCount[0].count >= event[0].max_people) {
                return res.status(400).json({ error: 'Достигнуто максимальное количество участников' });
            }
        }
        
        await db.query(
            'UPDATE event_participants SET status_id = ? WHERE event_id = ? AND user_id = ?',
            [statusRow[0].id, eventId, userId]
        );
        
        res.json({ success: true, message: `Заявка ${status === 'approved' ? 'подтверждена' : 'отклонена'}` });
        
    } catch (error) {
        console.error('Ошибка:', error);
        res.status(500).json({ error: 'Ошибка при обработке заявки' });
    }
});

// ========== ПОЛУЧИТЬ СООБЩЕНИЯ ЧАТА ==========
app.get('/api/events/:id/messages', async (req, res) => {
    try {
        const eventId = req.params.id;
        
        // Проверяем, участвует ли пользователь в мероприятии
        if (req.session.userId) {
            const [participant] = await db.query(
                'SELECT * FROM event_participants WHERE event_id = ? AND user_id = ? AND status_id = 2',
                [eventId, req.session.userId]
            );
            
            const [event] = await db.query('SELECT organizer_id FROM events WHERE id = ?', [eventId]);
            
            // Если не участник и не организатор
            if (participant.length === 0 && (event.length === 0 || event[0].organizer_id !== req.session.userId)) {
                return res.status(403).json({ error: 'Вы не участник этого мероприятия' });
            }
        } else {
            return res.status(401).json({ error: 'Необходимо авторизоваться' });
        }
        
        const [messages] = await db.query(`
            SELECT m.*, u.name as user_name
            FROM messages m
            JOIN users u ON m.user_id = u.id
            WHERE m.event_id = ?
            ORDER BY m.created_at ASC
            LIMIT 200
        `, [eventId]);
        
        res.json(messages);
        
    } catch (error) {
        console.error('Ошибка:', error);
        res.status(500).json({ error: 'Ошибка загрузки сообщений' });
    }
});

// ========== ОТПРАВИТЬ СООБЩЕНИЕ В ЧАТ ==========
app.post('/api/events/:id/messages', async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.status(401).json({ error: 'Необходимо авторизоваться' });
        }
        
        const eventId = req.params.id;
        const { message } = req.body;
        
        if (!message || message.trim().length === 0) {
            return res.status(400).json({ error: 'Сообщение не может быть пустым' });
        }
        
        // Проверяем, участвует ли пользователь
        const [participant] = await db.query(
            'SELECT * FROM event_participants WHERE event_id = ? AND user_id = ? AND status_id = 2',
            [eventId, req.session.userId]
        );
        
        const [event] = await db.query('SELECT organizer_id FROM events WHERE id = ?', [eventId]);
        
        if (participant.length === 0 && (event.length === 0 || event[0].organizer_id !== req.session.userId)) {
            return res.status(403).json({ error: 'Вы не участник этого мероприятия' });
        }
        
        await db.query(
            'INSERT INTO messages (event_id, user_id, message, created_at) VALUES (?, ?, ?, NOW())',
            [eventId, req.session.userId, message.trim()]
        );
        
        res.status(201).json({ success: true, message: 'Сообщение отправлено' });
        
    } catch (error) {
        console.error('Ошибка:', error);
        res.status(500).json({ error: 'Ошибка отправки сообщения' });
    }
});

// ========== ПОЛУЧИТЬ ПРОФИЛЬ ПОЛЬЗОВАТЕЛЯ ==========
app.get('/api/profile/:userId', async (req, res) => {
    try {
        const userId = req.params.userId;
        
        const [users] = await db.query(`
            SELECT id, name, email, phone, city, about, rating, 
                   registration_date, role, is_blocked
            FROM users 
            WHERE id = ? AND is_blocked = FALSE
        `, [userId]);
        
        if (users.length === 0) {
            return res.status(404).json({ error: 'Пользователь не найден' });
        }
        
        const user = users[0];
        
        // Считаем мероприятия пользователя
        const [eventsCreated] = await db.query(
            'SELECT COUNT(*) as count FROM events WHERE organizer_id = ?',
            [userId]
        );
        
        // Считаем мероприятия, в которых участвует
        const [eventsParticipated] = await db.query(`
            SELECT COUNT(*) as count FROM event_participants ep
            JOIN events e ON ep.event_id = e.id
            WHERE ep.user_id = ? AND ep.status_id = 2
        `, [userId]);
        
        // Получаем отзывы о пользователе
        const [reviews] = await db.query(`
            SELECT r.*, u.name as from_user_name
            FROM reviews r
            JOIN users u ON r.from_user_id = u.id
            WHERE r.to_user_id = ?
            ORDER BY r.created_at DESC
            LIMIT 10
        `, [userId]);
        
        // Проверяем, подписан ли текущий пользователь
        let isSubscribed = false;
        if (req.session.userId && req.session.userId !== userId) {
            const [sub] = await db.query(
                'SELECT id FROM subscriptions WHERE subscriber_id = ? AND organizer_id = ?',
                [req.session.userId, userId]
            );
            isSubscribed = sub.length > 0;
        }
        
        res.json({
            ...user,
            events_created: eventsCreated[0].count,
            events_participated: eventsParticipated[0].count,
            reviews: reviews,
            isSubscribed: isSubscribed
        });
        
    } catch (error) {
        console.error('Ошибка получения профиля:', error);
        res.status(500).json({ error: 'Ошибка загрузки профиля' });
    }
});

// ========== ОБНОВИТЬ ПРОФИЛЬ ==========
app.put('/api/profile', async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.status(401).json({ error: 'Необходимо авторизоваться' });
        }
        
        const { name, city, about } = req.body;
        
        const updates = [];
        const params = [];
        
        if (name && name.trim().length >= 2) {
            updates.push('name = ?');
            params.push(name.trim());
        }
        
        if (city && city.trim().length >= 2) {
            updates.push('city = ?');
            params.push(city.trim());
        }
        
        if (about !== undefined) {
            updates.push('about = ?');
            params.push(about || null);
        }
        
        if (updates.length === 0) {
            return res.status(400).json({ error: 'Нет данных для обновления' });
        }
        
        params.push(req.session.userId);
        
        await db.query(
            `UPDATE users SET ${updates.join(', ')} WHERE id = ?`,
            params
        );
        
        res.json({ success: true, message: 'Профиль обновлён' });
        
    } catch (error) {
        console.error('Ошибка обновления профиля:', error);
        res.status(500).json({ error: 'Ошибка обновления профиля' });
    }
});
// ========== МОИ ПОДПИСКИ ==========
app.get('/api/my-subscriptions', async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.status(401).json({ error: 'Необходимо авторизоваться' });
        }
        
        // Получаем список организаторов, на которых подписан пользователь
        const [subscriptions] = await db.query(`
            SELECT s.organizer_id, s.created_at as subscribed_at,
                   u.name, u.city, u.rating, u.about
            FROM subscriptions s
            JOIN users u ON s.organizer_id = u.id
            WHERE s.subscriber_id = ?
            ORDER BY s.created_at DESC
        `, [req.session.userId]);
        
        // Для каждого организатора получаем его активные мероприятия
        for (let sub of subscriptions) {
            const [events] = await db.query(`
                SELECT e.id, e.title, e.datetime, e.city, e.max_people,
                       (SELECT COUNT(*) FROM event_participants ep 
                        WHERE ep.event_id = e.id AND ep.status_id = 2) as current_participants
                FROM events e
                WHERE e.organizer_id = ? AND e.status_id = 1
                ORDER BY e.datetime ASC
                LIMIT 5
            `, [sub.organizer_id]);
            sub.events = events;
        }
        
        res.json(subscriptions);
        
    } catch (error) {
        console.error('Ошибка получения подписок:', error);
        res.status(500).json({ error: 'Ошибка загрузки подписок' });
    }
});

// ========== ПОДПИСАТЬСЯ НА ПОЛЬЗОВАТЕЛЯ ==========
app.post('/api/profile/:userId/subscribe', async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.status(401).json({ error: 'Необходимо авторизоваться' });
        }
        
        const subscriberId = req.session.userId;
        const organizerId = parseInt(req.params.userId);
        
        if (subscriberId === organizerId) {
            return res.status(400).json({ error: 'Нельзя подписаться на самого себя' });
        }
        
        // Проверяем, не подписан ли уже
        const [existing] = await db.query(
            'SELECT id FROM subscriptions WHERE subscriber_id = ? AND organizer_id = ?',
            [subscriberId, organizerId]
        );
        
        if (existing.length > 0) {
            return res.status(400).json({ error: 'Вы уже подписаны' });
        }
        
        await db.query(
            'INSERT INTO subscriptions (subscriber_id, organizer_id, created_at) VALUES (?, ?, NOW())',
            [subscriberId, organizerId]
        );
        
        res.json({ success: true, message: 'Подписка оформлена' });
        
    } catch (error) {
        console.error('Ошибка:', error);
        res.status(500).json({ error: 'Ошибка подписки' });
    }
});

// ========== ОТПИСАТЬСЯ ==========
app.delete('/api/profile/:userId/subscribe', async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.status(401).json({ error: 'Необходимо авторизоваться' });
        }
        
        await db.query(
            'DELETE FROM subscriptions WHERE subscriber_id = ? AND organizer_id = ?',
            [req.session.userId, parseInt(req.params.userId)]
        );
        
        res.json({ success: true, message: 'Отписка выполнена' });
        
    } catch (error) {
        console.error('Ошибка:', error);
        res.status(500).json({ error: 'Ошибка отписки' });
    }
});

// ========== ОСТАВИТЬ ОТЗЫВ ==========
app.post('/api/profile/:userId/review', async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.status(401).json({ error: 'Необходимо авторизоваться' });
        }
        
        const fromUserId = req.session.userId;
        const toUserId = parseInt(req.params.userId);
        const { rating, comment } = req.body;
        
        if (fromUserId === toUserId) {
            return res.status(400).json({ error: 'Нельзя оставить отзыв на самого себя' });
        }
        
        if (!rating || rating < 1 || rating > 5) {
            return res.status(400).json({ error: 'Оценка должна быть от 1 до 5' });
        }
        
        // Проверяем, участвовали ли вместе в мероприятии
        const [sharedEvents] = await db.query(`
            SELECT DISTINCT e.id FROM events e
            WHERE e.id IN (
                SELECT ep.event_id FROM event_participants ep 
                WHERE ep.user_id = ? AND ep.status_id = 2
                UNION
                SELECT e2.id FROM events e2 
                WHERE e2.organizer_id = ?
            )
            AND e.id IN (
                -- Мероприятия, где toUserId был участником (одобрен) ИЛИ организатором
                SELECT ep.event_id FROM event_participants ep 
                WHERE ep.user_id = ? AND ep.status_id = 2
                UNION
                SELECT e2.id FROM events e2 
                WHERE e2.organizer_id = ?
            )
        `, [fromUserId, fromUserId, toUserId, toUserId]);
        
        if (sharedEvents.length === 0 && fromUserId !== toUserId) {
            return res.status(400).json({ error: 'Вы можете оставить отзыв только после совместного мероприятия' });
        }
        
        // Проверяем, не оставлял ли уже отзыв
        const [existing] = await db.query(
            'SELECT id FROM reviews WHERE from_user_id = ? AND to_user_id = ?',
            [fromUserId, toUserId]
        );
        
        if (existing.length > 0) {
            return res.status(400).json({ error: 'Вы уже оставляли отзыв этому пользователю' });
        }
        
        await db.query(
            'INSERT INTO reviews (from_user_id, to_user_id, rating, comment, created_at) VALUES (?, ?, ?, ?, NOW())',
            [fromUserId, toUserId, rating, comment || null]
        );
        
        // Обновляем рейтинг пользователя
        const [avgRating] = await db.query(
            'SELECT AVG(rating) as avg FROM reviews WHERE to_user_id = ?',
            [toUserId]
        );
        
        const newRating = Math.round(avgRating[0].avg * 100) / 100;
        await db.query('UPDATE users SET rating = ? WHERE id = ?', [newRating, toUserId]);
        
        res.json({ success: true, message: 'Отзыв оставлен' });
        
    } catch (error) {
        console.error('Ошибка:', error);
        res.status(500).json({ error: 'Ошибка при оставлении отзыва' });
    }
});

// ========== СТАТИЧЕСКИЕ СТРАНИЦЫ ==========
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, '../frontend/index.html'));
});

app.get('/login.html', (req, res) => {
    res.sendFile(path.join(__dirname, '../frontend/login.html'));
});

app.get('/register.html', (req, res) => {
    res.sendFile(path.join(__dirname, '../frontend/register.html'));
});

// ========== ЗАПУСК ==========
app.listen(PORT, () => {
    console.log(`🚀 Сервер запущен на http://localhost:${PORT}`);
});