/**
 * html-validate source transform for built Hugo output.
 *
 * Two kinds of valid markup confuse the validator:
 *   - the image viewer and Live Photo stage hold empty <img> placeholders that
 *     viewer.js fills in at runtime, so `src` is legitimately absent;
 *   - Hugo alias pages are bare redirect documents without a <body>.
 *
 * Remove/replace only those exact placeholders so a genuinely missing `src`
 * or `alt` anywhere else still fails the check.
 */
const VIEWER_PLACEHOLDER =
  /<img\b(?=[^>]*\bclass=(?:"[^"]*\bviewer-image\b[^"]*"|viewer-image\b))(?![^>]*\bsrc=)[^>]*>/g;
const LIVE_STILL_PLACEHOLDER =
  /<span\b[^>]*\bclass=(?:"live-photo-still"|live-photo-still)\b[^>]*>\s*<img\b(?![^>]*\bsrc=)[^>]*>\s*<\/span>/g;
// The viewer close control is the dialog form's submit button; writing the
// implicit type out makes that explicit without changing behaviour.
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
