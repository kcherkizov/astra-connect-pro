const origin = 'https://music.yandex.ru';
const key = 'astra-connect-pro:music:v1';

export function musicLinks(value) {
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.origin !== origin || url.username || url.password) return null;
  const path = url.pathname.replace(/\/$/, '');
  const album = path.match(/^\/album\/(\d+)(?:\/track\/(\d+))?$/);
  const track = path.match(/^\/track\/(\d+)$/);
  const playlist = path.match(/^\/users\/([a-z0-9._-]+)\/playlists\/(\d+)$/i);
  const modernPlaylist = /^\/playlists\/[a-z0-9-]+$/i.test(path);
  const trackWidget = path === '/iframe' && url.hash.match(/^#track\/(\d+)\/(\d+)$/);
  const albumWidget = path.match(/^\/iframe\/album\/(\d+)$/);
  const playlistWidget = path.match(/^\/iframe\/playlist\/([a-z0-9._-]+)\/(\d+)$/i);
  if (album) return { page: origin + path, widget: origin + (album[2] ? '/iframe/#track/' + album[2] + '/' + album[1] : '/iframe/album/' + album[1]) };
  if (playlist) return { page: origin + path, widget: origin + '/iframe/playlist/' + playlist[1] + '/' + playlist[2] };
  if (track || modernPlaylist) return { page: origin + path };
  if (trackWidget) return { page: origin + '/album/' + trackWidget[2] + '/track/' + trackWidget[1], widget: origin + '/iframe/' + url.hash };
  if (albumWidget) return { page: origin + '/album/' + albumWidget[1], widget: origin + path };
  if (playlistWidget && playlistWidget[1] !== '.' && playlistWidget[1] !== '..') {
    return { page: origin + '/users/' + playlistWidget[1] + '/playlists/' + playlistWidget[2], widget: origin + path };
  }
  return null;
}

function initMusic() {
  const $ = id => document.getElementById(id);
  const input = $('music-url');
  const external = $('music-open-saved');
  const toggle = $('music-show');
  const widget = $('music-widget');
  const status = $('music-status');
  let selection = null;

  function render() {
    widget.replaceChildren();
    toggle.textContent = 'Открыть виджет';
    external.hidden = !selection;
    toggle.hidden = !selection?.widget;
    if (selection) external.href = selection.page;
    status.textContent = selection && !selection.widget ? 'Эта ссылка открывается в Яндекс Музыке.' : '';
  }
  try {
    selection = musicLinks(localStorage.getItem(key) || '');
    if (selection) input.value = selection.page;
  } catch {
    // The launcher still works when local storage is unavailable.
  }
  render();

  $('music-form').addEventListener('submit', event => {
    event.preventDefault();
    const next = musicLinks(input.value);
    if (!next) {
      status.textContent = 'Вставьте ссылку на трек, альбом, плейлист или виджет с music.yandex.ru.';
      return;
    }
    selection = next;
    input.value = next.page;
    render();
    try {
      localStorage.setItem(key, next.page);
      if (next.widget) status.textContent = 'Ссылка сохранена. Откройте виджет для прослушивания.';
    } catch {
      status.textContent = 'Ссылка доступна до закрытия страницы. Локальное сохранение недоступно.';
    }
    $('music-settings').open = false;
  });

  toggle.addEventListener('click', () => {
    if (!selection?.widget) return;
    if (widget.firstChild) {
      render();
      toggle.focus();
      return;
    }
    const frame = document.createElement('iframe');
    frame.title = 'Встроенный плеер Яндекс Музыки';
    frame.src = selection.widget;
    frame.allow = 'autoplay; encrypted-media';
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    widget.append(frame);
    toggle.textContent = 'Закрыть виджет';
    status.textContent = 'Для виджета нужна сеть. Если он не воспроизводит музыку, откройте ссылку в Яндекс Музыке.';
  });
}

initMusic();
