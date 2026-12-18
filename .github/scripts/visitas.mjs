// Busca no GoatCounter os visitantes por país e região e grava visitas.json (só números somados).
// Roda pela rotina .github/workflows/visitas.yml, com a chave no segredo GOATCOUNTER_TOKEN.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const SITE = 'https://tapiira.goatcounter.com/api/v0';
const DESDE = '2026-12-18';
const TOKEN = process.env.GOATCOUNTER_TOKEN;
if (!TOKEN) { console.error('Falta o segredo GOATCOUNTER_TOKEN.'); process.exit(1); }

const espera = ms => new Promise(r => setTimeout(r, ms));
async function api(caminho, params = {}) {
  const q = new URLSearchParams({ start: DESDE + 'T00:00:00Z', end: new Date().toISOString(), ...params });
  for (let t = 0; t < 4; t++) {
    const r = await fetch(`${SITE}${caminho}?${q}`, { headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' } });
    if (r.status === 429) { await espera(2000 * (t + 1)); continue; }
    if (!r.ok) throw new Error(`${caminho}: HTTP ${r.status} ${await r.text()}`);
    await espera(300); // limite de 4 pedidos por segundo
    return r.json();
  }
  throw new Error(`${caminho}: muitas tentativas`);
}
async function lista(caminho) {
  const itens = [];
  for (let offset = 0; offset < 2000; offset += 100) {
    const j = await api(caminho, { limit: 100, offset });
    itens.push(...(j.stats || []));
    if (!j.more) break;
  }
  return itens;
}

const total = await api('/stats/total');
const paises = [];
for (const p of await lista('/stats/locations')) {
  const cod = String(p.id || '').toUpperCase();
  if (!p.count || !cod) continue;
  let regioes = [];
  try {
    regioes = (await lista(`/stats/locations/${encodeURIComponent(p.id)}`))
      .map(r => ({ nome: String(r.name || '').replace(new RegExp('^' + String(p.name || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*[,:–-]\\s*'), '').trim(), n: r.count || 0 }))
      .filter(r => r.nome && r.n && !/^(unknown|\(unknown\)|desconhecid)/i.test(r.nome));
  } catch (e) { console.warn('regiões de', cod, e.message); }
  paises.push({ cod, nome: p.name || cod, n: p.count, regioes });
}
paises.sort((a, b) => b.n - a.n);

const dados = { desde: DESDE, visitantes: Number(total.total) || 0, paises };
const anterior = existsSync('visitas.json') ? JSON.parse(readFileSync('visitas.json', 'utf8')) : null;
if (anterior) { const { atualizado, ...resto } = anterior; if (JSON.stringify(resto) === JSON.stringify(dados)) { console.log('Sem mudanças.'); process.exit(0); } }
writeFileSync('visitas.json', JSON.stringify({ atualizado: new Date().toISOString(), ...dados }, null, 1) + '\n');
console.log(`visitas.json: ${dados.visitantes} visitantes, ${paises.length} países.`);
