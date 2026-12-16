// Save a hero to a file and load it on any table (the photo travels inside the file).
import { toast } from './ui.js';
import { uploadBlob } from './photo.js';

const FORMAT = 'nimble-vtt-hero';

export async function exportHero(app, a) {
  let img = null;
  if (a.img && a.img.startsWith('/uploads/')) {
    try {
      const blob = await (await fetch(a.img)).blob();
      img = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
    } catch { /* export without the photo */ }
  }
  const sheet = JSON.parse(JSON.stringify(a.sheet));
  if (sheet.res) delete sheet.res.uses; // per-turn use counters are table state, not part of the hero
  const data = { format: FORMAT, version: 1, exported: new Date().toISOString(), name: a.name, img, sheet };
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `${a.name.replace(/[^\w -]+/g, '').trim() || 'hero'}.nimble-hero.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}

/** Ask for a file, create the hero on this table (owned by you), and return its id. */
export function importHero(app) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      try {
        if (file.size > 3_000_000) throw new Error('That file is too big to be a hero.');
        const data = JSON.parse(await file.text());
        if (data?.format !== FORMAT || !data.sheet) throw new Error('That is not a Nimble VTT hero file.');
        const id = await app.send('actor.create', { type: 'hero', name: String(data.name || 'Imported hero').slice(0, 60), sheet: data.sheet });
        if (typeof data.img === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,/.test(data.img)) {
          try {
            const blob = await (await fetch(data.img)).blob();
            const url = await uploadBlob(app, blob);
            await app.send('actor.update', { id, patch: { img: url } });
          } catch { toast('Hero imported, but the photo could not be uploaded.', 'bad'); }
        }
        app.heroId = id;
        toast(`${data.name || 'Hero'} joined the table.`);
        resolve(id);
      } catch (e) {
        toast(e.message || 'Could not read that file.', 'bad');
        resolve(null);
      }
    };
    input.click();
  });
}

/** Bring a hero from a stand-alone sheet link (…/sheet/<id>) onto this table, owned by you. */
export async function importFromSheet(app, link) {
  const m = String(link || '').match(/(?:\/sheet\/)?([A-Za-z0-9]{8,40})(?:[?#].*)?\s*$/);
  if (!m) { toast('That does not look like a sheet link.', 'bad'); return null; }
  try {
    const r = await fetch(`/api/sheets/${m[1]}`);
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'Could not open that sheet.');
    const id = await app.send('actor.create', { type: 'hero', name: String(data.name || 'Hero').slice(0, 60), sheet: data.sheet });
    if (data.img) {
      try {
        const blob = await (await fetch(data.img)).blob();
        await app.send('actor.update', { id, patch: { img: await uploadBlob(app, blob) } });
      } catch { toast('Hero added, but the photo could not be copied.', 'bad'); }
    }
    app.heroId = id;
    toast(`${data.name || 'Hero'} joined the table.`);
    return id;
  } catch (e) {
    toast(e.message || 'Could not add that hero.', 'bad');
    return null;
  }
}
