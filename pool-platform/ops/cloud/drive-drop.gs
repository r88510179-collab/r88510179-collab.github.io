// Pool Platform: a write-only drop box for encrypted Commercial backups, into ONE Google Drive folder.
//
// Paste this file into a new Apps Script project of the Google account that owns the "Commercial Pool Backups" folder,
// run setupDrop() once (it stores the folder and a new random key in the script's properties and shows the key ONCE in
// the execution log, for the repository secret DRIVE_DROP_KEY), then Deploy > New deployment > Web app, "Execute as:
// Me", "Who has access: Anyone". The web app URL goes into the repository secret DRIVE_DROP_URL. Nothing here costs
// anything.
//
// What it accepts, and nothing else: one POST whose JSON is signed with that key (HMAC-SHA256), at most five minutes
// old, never seen before, asking for one of two things:
//   check  is the folder there? The answer is its name; nothing is written or read.
//   put    store one file named commercial-prod-<UTC>-<id>.tar.gz.age (into the folder itself) or
//          commercial-rehearsal-<today|final>-<UTC>-<id>.tar.gz.age (into its "Rehearsals (synthetic)" subfolder), whose
//          bytes match the size and SHA-256 the request states. A file of that name is never replaced: when it exists
//          and holds exactly these bytes (a retried request), the answer is that file; otherwise the request is refused.
// It never overwrites, lists, moves or deletes a file, and never returns file contents: the answer to a put is only the
// stored file's name, size, SHA-256 (computed again from the stored bytes) and id. The files are age-encrypted before
// they reach it, so it can neither read them nor tell anyone what they hold. Items in the trash are ignored. A request
// is authenticated before the script lock is taken, so requests without the key cannot keep the drop busy.

var NAME = /^commercial-(prod|rehearsal-today|rehearsal-final)-\d{8}T\d{6}Z-\d{1,10}\.tar\.gz\.age$/;
var MAX_BYTES = 30 * 1024 * 1024;
var MAX_BODY = Math.ceil(MAX_BYTES / 3) * 4 + 4096;
var WINDOW_MS = 5 * 60 * 1000;
var FOLDER_NAME = 'Commercial Pool Backups';
var REHEARSAL_FOLDER = 'Rehearsals (synthetic)';

function setupDrop() {
  var folderId = '1y-LRP-e0CjpAkQC6uPwrEVc3B7JjFV9u';
  var folder = DriveApp.getFolderById(folderId);
  if (folder.getName() !== FOLDER_NAME) throw new Error('this account cannot see the ' + FOLDER_NAME + ' folder');
  var key = hex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid() + Date.now()));
  PropertiesService.getScriptProperties().setProperties({FOLDER_ID: folderId, DROP_KEY: key});
  Logger.log('Copy this key into the repository secret DRIVE_DROP_KEY, then deploy the web app: ' + key);
}

function doGet() {
  return respond({ok: false, error: 'POST only'});
}

function doPost(e) {
  try {
    var text = e && e.postData ? String(e.postData.contents || '') : '';
    if (text.length > MAX_BODY) return respond({ok: false, error: 'too large'});
    var request = authenticate(text, Date.now());
    if (!request.ok) return respond(request);
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(30000)) return respond({ok: false, error: 'busy'});
    try {
      return respond(perform(request));
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    return respond({ok: false, error: 'internal'});
  }
}

// The text that is signed: the same seven lines for both operations (empty where an operation has no value).
function canonical(op, name, size, sha256, ts, nonce) {
  return ['v1', op, name, size, sha256, ts, nonce].join('\n');
}

// Format, signature and age: no lock, no Drive, no cache. A request without the key ends here.
function authenticate(text, now) {
  var key = PropertiesService.getScriptProperties().getProperty('DROP_KEY');
  if (!key) return {ok: false, error: 'not set up'};
  var request;
  try { request = JSON.parse(text); } catch (error) { return {ok: false, error: 'not JSON'}; }
  if (!request || request.v !== 1) return {ok: false, error: 'unknown version'};
  var op = String(request.op || '');
  if (op !== 'put' && op !== 'check') return {ok: false, error: 'unknown operation'};
  var ts = Number(request.ts), nonce = String(request.nonce || ''), sig = String(request.sig || '');
  if (!Number.isInteger(ts) || !/^[0-9a-f]{32}$/.test(nonce)) return {ok: false, error: 'malformed'};
  var name = '', size = '', sha256 = '';
  if (op === 'put') {
    name = String(request.name || ''); size = Number(request.size); sha256 = String(request.sha256 || '');
    if (!NAME.test(name)) return {ok: false, error: 'name not accepted'};
    if (!(Number.isInteger(size) && size > 0 && size <= MAX_BYTES) || !/^[0-9a-f]{64}$/.test(sha256)) return {ok: false, error: 'malformed'};
  }
  if (!same(hex(Utilities.computeHmacSha256Signature(canonical(op, name, size, sha256, ts, nonce), key)), sig)) return {ok: false, error: 'signature'};
  if (!(Math.abs(now - ts) <= WINDOW_MS)) return {ok: false, error: 'stale'};
  return {ok: true, op: op, name: name, size: size, sha256: sha256, nonce: nonce, data: op === 'put' ? String(request.data || '') : ''};
}

// Under the script lock: the nonce, then the folder, then the one file.
function perform(request) {
  var props = PropertiesService.getScriptProperties();
  var cache = CacheService.getScriptCache();
  if (cache.get('nonce:' + request.nonce)) return {ok: false, error: 'replayed'};
  cache.put('nonce:' + request.nonce, '1', 1800);
  var folder = DriveApp.getFolderById(props.getProperty('FOLDER_ID'));
  if (folder.isTrashed() || folder.getName() !== FOLDER_NAME) return {ok: false, error: 'folder unavailable'};
  if (request.op === 'check') return {ok: true, folder: folder.getName()};
  var bytes = Utilities.base64Decode(request.data);
  if (bytes.length !== request.size) return {ok: false, error: 'size'};
  if (digest(bytes) !== request.sha256) return {ok: false, error: 'sha256'};
  if (request.name.indexOf('commercial-rehearsal-') === 0) {
    folder = first(folder.getFoldersByName(REHEARSAL_FOLDER)) || folder.createFolder(REHEARSAL_FOLDER);
  }
  // A file this drop stored before (Drive's search may not list a new file at once), or one already in the folder.
  var present = null, known = props.getProperty('stored:' + request.name);
  if (known) {
    try { present = DriveApp.getFileById(known); } catch (error) { present = null; }
    if (present && present.isTrashed()) present = null;
  }
  if (!present) present = first(folder.getFilesByName(request.name));
  if (present) {
    var held = present.getBlob().getBytes();
    if (held.length === request.size && digest(held) === request.sha256) return stored(present, held, folder, true);
    return {ok: false, error: 'exists'};
  }
  var file = folder.createFile(Utilities.newBlob(bytes, 'application/octet-stream', request.name));
  props.setProperty('stored:' + request.name, file.getId());
  return stored(file, file.getBlob().getBytes(), folder, false);
}

// The first item of a Drive iterator that is not in the trash.
function first(items) {
  while (items.hasNext()) {
    var item = items.next();
    if (!item.isTrashed()) return item;
  }
  return null;
}

function stored(file, bytes, folder, existing) {
  return {ok: true, name: file.getName(), size: bytes.length, sha256: digest(bytes), id: file.getId(), folder: folder.getName(), existing: existing};
}

function digest(bytes) {
  return hex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes));
}

function hex(bytes) {
  var out = '';
  for (var i = 0; i < bytes.length; i++) out += ('0' + ((bytes[i] + 256) % 256).toString(16)).slice(-2);
  return out;
}

function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function respond(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}
