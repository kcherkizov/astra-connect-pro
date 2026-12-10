import { sample, consumption } from './model.mjs';

const $ = id => document.getElementById(id);
const key = 'astra-connect-pro:v1';
const empty = { trips: [], fills: [], services: [], park: null, active: null, night: false, voice: false };
let state = empty;
try {
  const saved = JSON.parse(localStorage.getItem(key));
  if (saved?.trips && saved?.fills && saved?.services) state = { ...empty, ...saved };
} catch {
  $('notice').textContent = 'Не удалось прочитать локальный журнал.';
}

function save(patch) {
  const next = { ...state, ...patch };
  try {
    localStorage.setItem(key, JSON.stringify(next));
    state = next;
    $('notice').textContent = '';
    return true;
  } catch {
    $('notice').textContent = 'Не удалось сохранить данные. Проверьте доступность хранилища и свободное место.';
    return false;
  }
}

const fmt = (n, digits = 0) => n.toLocaleString('ru-RU', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const when = t => new Date(t).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
function today() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}
function duration(ms) {
  const s = Math.floor(ms / 1000);
  return [Math.floor(s / 60), s % 60].map(n => String(n).padStart(2, '0')).join(':');
}

let watch = null, previous = null, anchor = null, received = 0, speed = null, segmentStart = null, generation = 0;
let message = 'GPS выключен. Начните поездку для измерения скорости.';

function speak(text, test = false) {
  if (!test && !state.voice) return;
  if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) {
    if (test) $('notice').textContent = 'На этом устройстве синтез речи недоступен.';
    return;
  }
  const speech = new SpeechSynthesisUtterance(text);
  speech.lang = 'ru-RU';
  speech.onerror = () => { if (test) $('notice').textContent = 'iPhone не воспроизвёл тестовую подсказку.'; };
  window.speechSynthesis.speak(speech);
}

function showDrive() {
  const trip = state.active;
  const recent = watch !== null && Date.now() - received <= 10000;
  $('gps').textContent = recent || watch === null || !received ? message : 'GPS: последние координаты устарели.';
  $('speed').textContent = recent && speed !== null ? fmt(speed * 3.6) : '—';
  $('distance').textContent = fmt((trip?.metres ?? 0) / 1000, 2) + ' км';
  $('elapsed').textContent = duration((trip?.ms ?? 0) + (segmentStart === null ? 0 : Date.now() - segmentStart));
  $('peak').textContent = trip?.peak == null ? '—' : fmt(trip.peak * 3.6);
  $('start').disabled = !!trip;
  $('stop').disabled = !trip;
}

function stopWatch() {
  generation++;
  if (watch !== null) navigator.geolocation.clearWatch(watch);
  watch = null;
  previous = anchor = null;
  received = 0;
  speed = null;
  if (segmentStart !== null && state.active) {
    save({ active: { ...state.active, ms: state.active.ms + Math.max(0, Date.now() - segmentStart) } });
  }
  segmentStart = null;
}
function gpsError(error) {
  return error.code === 1 ? 'Разрешите геопозицию для сайта в настройках iPhone.' :
    'Координаты пока недоступны. GPS лучше работает под открытым небом.';
}

const geoOptions = { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 };
function startWatch() {
  if (!state.active || document.hidden || watch !== null) return;
  if (!navigator.geolocation) {
    message = 'Геопозиция недоступна. Откройте приложение по HTTPS.';
    showDrive();
    return;
  }
  const current = ++generation;
  message = 'Ожидание GPS…';
  watch = navigator.geolocation.watchPosition(position => {
    if (current !== generation || document.hidden || !state.active) return;
    const c = position.coords;
    if (!Number.isFinite(c.accuracy) || c.accuracy > 50 || Date.now() - position.timestamp > 10000) {
      previous = anchor = null;
      speed = null;
      message = 'Ожидание точного GPS-сигнала.';
      showDrive();
      return;
    }
    const point = { lat: c.latitude, lon: c.longitude, accuracy: c.accuracy, speed: c.speed, time: position.timestamp };
    if (previous && point.time <= previous.time) return;
    const instant = sample(previous, point);
    if (instant.outlier) return;
    if (!anchor || point.time - anchor.time > 15000) anchor = point;
    const movement = sample(anchor, point);
    if (movement.outlier) {
      anchor = previous = point;
      return;
    }
    received = Date.now();
    segmentStart ??= received;
    previous = point;
    if (movement.moved) anchor = point;
    speed = instant.speed ?? movement.speed;
    const trip = state.active;
    const peak = speed === null ? trip.peak : Math.max(trip.peak ?? 0, speed);
    if (movement.metres || trip.peak !== peak) save({ active: { ...trip, metres: trip.metres + movement.metres, peak } });
    message = 'GPS · точность ±' + Math.ceil(c.accuracy) + ' м';
    showDrive();
  }, error => {
    if (current !== generation) return;
    previous = anchor = null;
    speed = null;
    received = 0;
    if (error.code === 1) stopWatch();
    message = gpsError(error);
    showDrive();
  }, geoOptions);
  showDrive();
}

$('start').onclick = () => {
  if (!save({ active: { start: Date.now(), ms: 0, metres: 0, peak: null } })) return;
  speak('Поездка началась');
  startWatch();
};
$('stop').onclick = () => {
  if (!state.active) return;
  stopWatch();
  const trip = { ...state.active, end: Date.now() };
  const trips = trip.peak !== null || trip.ms || trip.metres ? [trip, ...state.trips] : state.trips;
  if (!save({ active: null, trips })) {
    message = 'Сохранение не удалось. Нажмите «Завершить» ещё раз.';
    showDrive();
    return;
  }
  message = trips === state.trips && trips[0] === trip ? 'Поездка сохранена.' : 'Запись завершена без данных GPS.';
  speak('Запись завершена');
  render();
};

document.addEventListener('visibilitychange', () => {
  if (document.hidden && state.active) {
    stopWatch();
    message = 'Запись приостановлена.';
  } else if (state.active) startWatch();
});
window.addEventListener('pagehide', stopWatch);
window.addEventListener('pageshow', startWatch);
setInterval(showDrive, 1000);

$('save-park').onclick = () => {
  if (!navigator.geolocation) {
    $('notice').textContent = 'Геопозиция недоступна. Откройте приложение по HTTPS.';
    return;
  }
  const button = $('save-park');
  button.disabled = true;
  button.textContent = 'Определяем координаты…';
  const reset = () => { button.disabled = false; button.textContent = 'Запомнить место'; };
  navigator.geolocation.getCurrentPosition(({ coords: c }) => {
    reset();
    if (c.accuracy > 100) {
      $('notice').textContent = 'GPS пока слишком неточный. Повторите попытку.';
      return;
    }
    if (!save({ park: { lat: c.latitude, lon: c.longitude, accuracy: c.accuracy, time: Date.now() } })) return;
    render();
    speak('Место парковки сохранено');
  }, error => { reset(); $('notice').textContent = gpsError(error); }, geoOptions);
};

function list(id, values, describe, fallback) {
  $(id).replaceChildren(...(values.length ? values.map(describe) : [fallback]).map(text => {
    const item = document.createElement('li');
    item.textContent = text;
    return item;
  }));
}
function render() {
  showDrive();
  document.documentElement.dataset.theme = state.night ? 'night' : 'day';
  $('theme').setAttribute('aria-pressed', String(state.night));
  $('theme').textContent = state.night ? 'День' : 'Ночь';
  $('voice').checked = state.voice;
  const park = state.park;
  $('route').hidden = $('map').hidden = !park;
  if (park) {
    $('parking').textContent = when(park.time) + ' · ±' + Math.ceil(park.accuracy) + ' м · ' + park.lat.toFixed(5) + ', ' + park.lon.toFixed(5);
    $('route').href = 'yandexnavi://build_route_on_map?lat_to=' + park.lat + '&lon_to=' + park.lon;
    $('map').href = 'https://yandex.ru/maps/?pt=' + park.lon + ',' + park.lat + '&z=17';
  }
  $('trip-total').textContent = state.trips.length + ' зап. · ' + fmt(state.trips.reduce((sum, trip) => sum + trip.metres, 0) / 1000, 2) + ' км';
  list('trips', state.trips, t => when(t.start) + ' · ' + fmt(t.metres / 1000, 2) + ' км · ' + duration(t.ms) +
    (t.peak === null ? '' : ' · макс. ' + fmt(t.peak * 3.6) + ' км/ч'), 'Здесь появятся завершённые поездки.');
  const result = consumption(state.fills);
  $('fuel-total').textContent = 'Заправки · ' + fmt(state.fills.reduce((sum, f) => sum + f.cost, 0), 2) +
    ' ₽ · Расход: ' + (result === null ? 'нужны два полных бака' : fmt(result, 1) + ' л/100 км');
  list('fills', state.fills, f => f.date + ' · ' + fmt(f.odo) + ' км · ' + fmt(f.liters, 2) + ' л · ' +
    fmt(f.cost, 2) + ' ₽' + (f.full ? ' · полный бак' : ''), 'Заправок пока нет.');
  const odo = Math.max(0, ...state.fills.map(f => f.odo), ...state.services.map(s => s.odo));
  list('services', state.services, s => {
    const due = [s.dueDate, s.dueOdo === null ? '' : fmt(s.dueOdo) + ' км'].filter(Boolean).join(' / ');
    const reached = (s.dueDate && s.dueDate <= today()) || (s.dueOdo !== null && s.dueOdo <= odo);
    return s.date + ' · ' + s.job + ' · ' + fmt(s.odo) + ' км' + (s.cost === null ? '' : ' · ' + fmt(s.cost, 2) + ' ₽') +
      (due ? (reached ? ' · Срок ТО наступил: ' : ' · Следующее ТО: ') + due : '');
  }, 'Записей ТО пока нет.');
}

for (const [id, collection] of [['fuel', 'fills'], ['service', 'services']]) {
  const form = $(id);
  form.elements.date.value = today();
  form.onsubmit = event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    const optional = key => data[key] ? Number(data[key]) : null;
    const common = { date: data.date, odo: Number(data.odo), time: Date.now() };
    const entry = id === 'fuel'
      ? { ...common, liters: Number(data.liters), cost: Number(data.cost), full: !!data.full }
      : { ...common, job: data.job.trim(), cost: optional('cost'), dueDate: data.dueDate, dueOdo: optional('dueOdo') };
    if (id === 'service' && !entry.job) {
      $('notice').textContent = 'Укажите название работы.';
      return;
    }
    if (!save({ [collection]: [entry, ...state[collection]] })) return;
    form.reset();
    form.elements.date.value = today();
    render();
  };
}

$('theme').onclick = () => { if (save({ night: !state.night })) render(); };
$('voice').onchange = () => {
  if (save({ voice: $('voice').checked }) && state.voice) speak('Голосовые подсказки включены');
  render();
};
$('voice-test').onclick = () => speak('Астра Коннект. Проверка звука.', true);
$('backup').onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'astra-connect-' + today() + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
};
render();
startWatch();
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {
    $('notice').textContent = 'Офлайн-кэш не установлен. Для запуска понадобится сеть.';
  });
}
