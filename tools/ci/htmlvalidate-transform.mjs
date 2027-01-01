const VIEWER_PLACEHOLDER =
  /<img\b(?=[^>]*\bclass=(?:"[^"]*\bviewer-image\b[^"]*"|viewer-image\b))(?![^>]*\bsrc=)[^>]*>/g;
const LIVE_STILL_PLACEHOLDER =
  /<span\b[^>]*\bclass=(?:"live-photo-still"|live-photo-still)\b[^>]*>\s*<img\b(?![^>]*\bsrc=)[^>]*>\s*<\/span>/g;
const VIEWER_CLOSE = /(<button\b)(?=[^>]*\bdata-viewer-close\b)(?![^>]*\btype=)/g;

export default function transform(source) {
  let data = source.data;
  if (/http-equiv=(?:"refresh"|refresh)/i.test(data) && !/<body\b/i.test(data)) {
    data = data.replace(/<\/head>/i, "</head><body></body>");
  }
  source.data = data
    .replace(VIEWER_PLACEHOLDER, "")
    .replace(LIVE_STILL_PLACEHOLDER, '<span class="live-photo-still"></span>')
    .replace(VIEWER_CLOSE, '$1 type=submit');
  return source;
}

transform.api = 1;
