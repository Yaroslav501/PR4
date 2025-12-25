let isUpdating = false;

// Учетные данные
const AUTH_CREDENTIALS = "Basic " + btoa("admin:65890708");

async function fetchData(url) {
    const resp = await fetch(url, {
        headers: { "Authorization": AUTH_CREDENTIALS }
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return await resp.json();
}

// Обновление виджета
function updateWidget(id, updateFn) {
    const container = document.getElementById(id);
    if (!container) return;
    const originalHTML = container.innerHTML;
    container.innerHTML = '<div class="text-center"><small class="text-muted">Обновление...</small></div>';
    Promise.resolve().then(() => updateFn()).catch(err => {
        console.error(`Ошибка в виджете "${id}":`, err);
        container.innerHTML = originalHTML;
    });
}

// Обновление дашборда
async function updateDashboard() {
    if (isUpdating) return;
    isUpdating = true;
    try {
        const [
            stats,
            hourly,
            topUsers,
            topProcs,
            agents,
            logins,
            hosts,
            eventTypes
        ] = await Promise.all([
            fetchData('/api/stats'),
            fetchData('/api/events_by_hour'),
            fetchData('/api/top_users'),
            fetchData('/api/top_processes'),
            fetchData('/api/agents'),
            fetchData('/api/last_logins'),
            fetchData('/api/hosts'),
            fetchData('/api/event_types')
        ]);

        document.getElementById('total-events').textContent = stats?.total_events || '—';

        // Активные агенты
        updateWidget('active-agents', () => {
            const list = document.getElementById('active-agents');
            list.innerHTML = '';
            if (!Array.isArray(agents)) {
                list.innerHTML = '<li class="list-group-item text-muted">Нет данных</li>';
                return;
            }
            agents.forEach(a => {
                const li = document.createElement('li');
                li.className = 'list-group-item';
                li.textContent = `${a.agent} (последняя активность: ${a.last_seen})`;
                list.appendChild(li);
            });
        });

        // Последние входы
        updateWidget('last-logins', () => {
            const list = document.getElementById('last-logins');
            list.innerHTML = '';
            if (!Array.isArray(logins)) {
                list.innerHTML = '<li class="list-group-item text-muted">Нет данных</li>';
                return;
            }
            logins.forEach(ev => {
                const li = document.createElement('li');
                li.className = 'list-group-item';
                li.textContent = `${ev.user}@${ev.hostname || '—'} — ${ev.timestamp}`;
                list.appendChild(li);
            });
        });

        // Хосты
        updateWidget('hosts-list', () => {
            const list = document.getElementById('hosts-list');
            list.innerHTML = '';
            if (!Array.isArray(hosts)) {
                list.innerHTML = '<li class="list-group-item text-muted">Нет данных</li>';
                return;
            }
            hosts.forEach(h => {
                const li = document.createElement('li');
                li.className = 'list-group-item';
                li.textContent = `${h.host}: ${h.count} событий`;
                list.appendChild(li);
            });
        });

        // Топ пользователей
        updateWidget('top-users', () => {
            const list = document.getElementById('top-users');
            list.innerHTML = '';
            if (!Array.isArray(topUsers)) {
                list.innerHTML = '<li class="list-group-item text-muted">Нет данных</li>';
                return;
            }
            topUsers.forEach(u => {
                const li = document.createElement('li');
                li.className = 'list-group-item';
                li.textContent = `${u.user} (${u.count} событий)`;
                list.appendChild(li);
            });
        });

        // Топ процессов
        updateWidget('top-processes', () => {
            const list = document.getElementById('top-processes');
            list.innerHTML = '';
            if (!Array.isArray(topProcs)) {
                list.innerHTML = '<li class="list-group-item text-muted">Нет данных</li>';
                return;
            }
            topProcs.forEach(p => {
                const li = document.createElement('li');
                li.className = 'list-group-item';
                li.textContent = `${p.process} (${p.count} событий)`;
                list.appendChild(li);
            });
        });

        // Серьёзность событий
        updateWidget('severityChart', () => {
            const ctx = document.getElementById('severityChart').getContext('2d');
            Chart.getChart(ctx)?.destroy();
            const data = stats?.severity_distribution || {};
            const labels = Object.keys(data);
            const values = Object.values(data);
            if (labels.length === 0) {
                ctx.canvas.parentNode.innerHTML = '<div class="text-center text-muted">Нет данных</div>';
                return;
            }

            const colors = labels.map(sev => {
                switch (sev) {
                    case 'low':    return '#28a745';
                    case 'medium': return '#ffc107';
                    case 'high':   return '#dc3545';
                    default:       return '#6c757d';
                }
            });

            new Chart(ctx, {
                type: 'bar',
                data: {
                    labels: labels,
                    datasets: [{
                        label: 'События',
                        data: values,
                        backgroundColor: colors,
                        borderColor: 'rgba(0,0,0,0.1)',
                        borderWidth: 1
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { display: false },
                        tooltip: {
                            callbacks: {
                                label: function(context) {
                                    return `${context.label}: ${context.raw} событий`;
                                }
                            }
                        }
                    },
                    scales: {
                        y: {
                            beginAtZero: true,
                            title: {
                                display: true,
                                text: 'Количество'
                            }
                        }
                    }
                }
            });
        });

        // Активность по часам
        updateWidget('hourlyChart', () => {
            const ctx = document.getElementById('hourlyChart').getContext('2d');
            Chart.getChart(ctx)?.destroy();
            if (!Array.isArray(hourly)) {
                ctx.canvas.parentNode.innerHTML = '<div class="text-center text-muted">Нет данных</div>';
                return;
            }
            new Chart(ctx, {
                type: 'line',
                data: {
                    labels: hourly.map(x => x.hour),
                    datasets: [{
                        label: 'Событий в час',
                        data: hourly.map(x => x.count),
                        borderColor: '#007bff',
                        tension: 0.1,
                        fill: false
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { display: false }
                    }
                }
            });
        });

        // Типы событий
        updateWidget('eventTypesChart', () => {
            const ctx = document.getElementById('eventTypesChart').getContext('2d');
            Chart.getChart(ctx)?.destroy();
            const data = eventTypes || {};
            const labels = Object.keys(data);
            const values = Object.values(data);
            if (labels.length === 0) {
                ctx.canvas.parentNode.innerHTML = '<div class="text-center text-muted">Нет данных</div>';
                return;
            }

            const colors = labels.map((_, i) => {
                const max = Math.min(labels.length, 10);
                const lightness = 90 - (i * (60 / max));
                return `hsl(120, 70%, ${lightness}%)`;
            });

            new Chart(ctx, {
                type: 'bar',
                data: {
                    labels: labels,
                    datasets: [{
                        label: 'Типы событий',
                        data: values,
                        backgroundColor: colors,
                        borderColor: 'rgba(0,0,0,0.1)',
                        borderWidth: 1
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { display: false },
                        tooltip: {
                            callbacks: {
                                label: function(context) {
                                    return `${context.label}: ${context.raw} событий`;
                                }
                            }
                        }
                    },
                    scales: {
                        y: {
                            beginAtZero: true,
                            title: {
                                display: true,
                                text: 'Количество'
                            }
                        }
                    }
                }
            });
        });
    } catch (e) {
        console.error("Критическая ошибка дашборда:", e);
        const content = document.getElementById('dashboard-content');
        if (content) content.innerHTML = `<div class="alert alert-danger">Ошибка: ${e.message}</div>`;
    } finally {
        isUpdating = false;
    }
}

// Построение url для событий с фильтрами
function buildEventsUrl(filters = {}, limit = 100) {
    let url = `/api/events?limit=${limit}`;
    if (filters.user) url += `&user=${encodeURIComponent(filters.user)}`;
    if (filters.severity) url += `&severity=${encodeURIComponent(filters.severity)}`;
    if (filters.event_type) url += `&event_type=${encodeURIComponent(filters.event_type)}`;
    if (filters.start_time) url += `&start_time=${encodeURIComponent(filters.start_time)}`;
    if (filters.end_time) url += `&end_time=${encodeURIComponent(filters.end_time)}`;
    return url;
}

// Загрузка таблицы событий
async function loadEvents(filters = {}) {
    const url = buildEventsUrl(filters, 100);
    try {
        const events = await fetchData(url);
        const tbody = document.querySelector('#events-table tbody');
        if (!tbody) return;
        tbody.innerHTML = '';
        if (!Array.isArray(events) || events.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted">Нет событий</td></tr>';
            return;
        }
        events.forEach(ev => {
            const row = document.createElement('tr');
            row.setAttribute('data-event-id', ev._id);
            row.style.cursor = 'pointer';
            row.innerHTML = `
                <td>${ev.timestamp}</td>
                <td>${ev.hostname || '—'}</td>
                <td>${ev.user || '—'}</td>
                <td>${ev.severity}</td>
                <td>${ev.event_type}</td>
                <td>${ev.process || '—'}</td>
                <td style="display: none;">${ev._id}</td>
            `;
            row.addEventListener('click', () => {
                window.location.href = `/event/${ev._id}`;
            });
            tbody.appendChild(row);
        });
    } catch (e) {
        console.error("Ошибка загрузки событий:", e);
        const tbody = document.querySelector('#events-table tbody');
        if (tbody) {
            tbody.innerHTML = `<tr><td colspan="7" class="text-center text-danger">Ошибка: ${e.message}</td></tr>`;
        }
    }
}

// Экспорт данных
async function exportEvents(format) {
    const form = document.getElementById('filter-form');
    const filters = {};
    if (form) {
        const formData = new FormData(form);
        if (formData.get('user')) filters.user = formData.get('user');
        if (formData.get('severity')) filters.severity = formData.get('severity');
        if (formData.get('event_type')) filters.event_type = formData.get('event_type');
        if (formData.get('start_time')) filters.start_time = formData.get('start_time');
        if (formData.get('end_time')) filters.end_time = formData.get('end_time');
    }
    try {
        const url = buildEventsUrl(filters, -1); // -1 = все события
        const data = await fetchData(url);
        if (!Array.isArray(data) || data.length === 0) {
            alert("Нет данных для экспорта.");
            return;
        }
        let blob;
        let filename;
        if (format === 'json') {
            const jsonStr = JSON.stringify(data, null, 2);
            blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
            filename = `siem_events_${new Date().toISOString().slice(0, 10)}.json`;
        } else if (format === 'csv') {
            const headers = ['timestamp', 'hostname', 'user', 'severity', 'event_type', 'process', 'command', 'raw_log'];
            const csvContent = [
                headers.join(','),
                ...data.map(ev =>
                    headers.map(h => {
                        let val = ev[h] ?? '';
                        if (typeof val === 'string') {
                            val = val.replace(/"/g, '""');
                            if (val.includes(',') || val.includes('\n') || val.includes('"')) {
                                val = `"${val}"`;
                            }
                        }
                        return val;
                    }).join(',')
                )
            ].join('\n');
            blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
            filename = `siem_events_${new Date().toISOString().slice(0, 10)}.csv`;
        } else {
            throw new Error("Неподдерживаемый формат");
        }
        const urlObj = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = urlObj;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(urlObj);
    } catch (e) {
        console.error("Ошибка экспорта:", e);
        alert(`Ошибка экспорта: ${e.message}`);
    }
}

// Обработка фильтров
document.getElementById('filter-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const formData = new FormData(e.target);
    const filters = {};
    if (formData.get('user')) filters.user = formData.get('user');
    if (formData.get('severity')) filters.severity = formData.get('severity');
    if (formData.get('event_type')) filters.event_type = formData.get('event_type');
    if (formData.get('start_time')) filters.start_time = formData.get('start_time');
    if (formData.get('end_time')) filters.end_time = formData.get('end_time');
    loadEvents(filters);
});

// Инициализация
document.addEventListener('DOMContentLoaded', () => {
    if (document.getElementById('dashboard-content')) {
        updateDashboard();
        setInterval(updateDashboard, 30_000);
    }
    if (document.getElementById('events-table')) {
        loadEvents();
    }
});
