async function loadNavbar() {
    const navbarPlaceholder = document.getElementById('navbar-placeholder');
    if (!navbarPlaceholder) return;
    let user = null;
    try {
        const response = await fetch('/api/me');
        const data = await response.json();
        if (data.isAuthenticated && data.user) {
            user = data.user;
        }
    } catch (error) {
        console.error('Ошибка:', error);
    }
    
    if (user) {
        navbarPlaceholder.innerHTML = `
            <div style="background: white; padding: 12px 20px; border-bottom: 1px solid #eee;">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <a href="/" style="font-size: 20px; font-weight: bold; text-decoration: none; color: #333;">🎯 ДосугМесто</a>
                    <div style="position: relative;">
                        <button id="userBtn" style="background: #667eea; color: white; border: none; padding: 6px 12px; border-radius: 20px;">${user.name} </button>
                        <div id="userMenu" style="display: none; position: absolute; right: 0; top: 35px; background: white; border: 1px solid #ddd; border-radius: 8px; min-width: 180px;">
                            <a href="/my-events.html" style="display: block; padding: 8px 12px; text-decoration: none; color: #333;">📋 Мои мероприятия</a>
                            <a href="/create-event.html" style="display: block; padding: 8px 12px; text-decoration: none; color: #333;">➕ Создать</a>
                            <a href="/profile.html?id=${user.id}" style="display: block; padding: 8px 12px; text-decoration: none; color: #333;">👤 Профиль</a>
                            <a href="/subscriptions.html" style="display: block; padding: 8px 12px; text-decoration: none; color: #333;">🔔 Подписки</a>
                            <div style="height: 1px; background: #eee;"></div>
                            <a href="#" id="logoutBtn" style="display: block; padding: 8px 12px; text-decoration: none; color: #dc3545;">🚪 Выйти</a>
                        </div>
                    </div>
                </div>
            </div>
        `;
        
        const userBtn = document.getElementById('userBtn');
        const userMenu = document.getElementById('userMenu');
        
        userBtn?.addEventListener('click', (e) => {
            e.stopPropagation();
            userMenu.style.display = userMenu.style.display === 'block' ? 'none' : 'block';
        });
        
        document.addEventListener('click', () => {
            userMenu.style.display = 'none';
        });
        
        document.getElementById('logoutBtn')?.addEventListener('click', async (e) => {
            e.preventDefault();
            await fetch('/api/logout', { method: 'POST' });
            window.location.href = '/';
        });
        
    } else {
        navbarPlaceholder.innerHTML = `
            <div style="background: white; padding: 12px 20px; border-bottom: 1px solid #eee;">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <a href="/" style="font-size: 20px; font-weight: bold; text-decoration: none; color: #333;">🎯 ДосугМесто</a>
                    <div>
                        <a href="/login.html" style="background: #667eea; color: white; border: none; padding: 6px 12px; border-radius: 20px; text-decoration: none; margin-right: 8px;">Войти</a>
                        <a href="/register.html" style="background: #fff; color: #667eea; border: 1px solid #667eea; padding: 6px 12px; border-radius: 20px; text-decoration: none;">Регистрация</a>
                    </div>
                </div>
            </div>
        `;
    }
}

// Загружаем шапку, когда страница загрузилась
document.addEventListener('DOMContentLoaded', loadNavbar);