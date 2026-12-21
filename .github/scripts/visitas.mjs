// Busca no GoatCounter os visitantes por país e região e grava visitas.json (só números somados).
// Roda pela rotina .github/workflows/visitas.yml, com a chave no segredo GOATCOUNTER_TOKEN.
// O total é a soma dos países; se uma pergunta falhar, o resto segue e o motivo aparece nas anotações da execução.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const SITE = 'https://tapiira.goatcounter.com/api/v0';
const DESDE = '2026-12-18';
const TOKEN = (process.env.GOATCOUNTER_TOKEN || '').trim();
const aviso = m => console.log(`::warning::${String(m).replace(/\r?\n/g, ' ')}`);
const erro = m => console.log(`::error::${String(m).replace(/\r?\n/g, ' ')}`);

async function main() {
  if (!TOKEN) throw new Error('Falta o segredo GOATCOUNTER_TOKEN.');
  if (/\s/.test(TOKEN) || TOKEN.length < 10) throw new Error('A chave GOATCOUNTER_TOKEN parece vazia ou com espaços.');

  const espera = ms => new Promise(r => setTimeout(r, ms));
  const amanha = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  // formatos de período, do mais preciso ao mais simples; um "não encontrado" ou "pedido inválido" faz tentar o seguinte
  const PERIODOS = [{ start: DESDE + 'T00:00:00Z', end: amanha + 'T00:00:00Z' }, { start: DESDE, end: amanha }, { start: DESDE }, {}];
  let periodo = 0;

  async function api(caminho, params = {}) {
    for (let t = 0; t < 8; t++) {
      const q = new URLSearchParams({ ...PERIODOS[periodo], ...params });
      const r = await fetch(`${SITE}${caminho}?${q}`, { headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' } });
      if (r.status === 429) { await espera(2000 * (t + 1)); continue; }
      if (r.status === 401 || r.status === 403) throw new Error(`${caminho}: a chave foi recusada (HTTP ${r.status}). Gere outra em Settings → API e troque o segredo GOATCOUNTER_TOKEN.`);
      if ((r.status === 400 || r.status === 404) && periodo < PERIODOS.length - 1) {
        console.log(`${caminho}: HTTP ${r.status} ${(await r.text()).slice(0, 200)} — tentando outro formato de período`);
        periodo++;
        continue;
      }
      if (!r.ok) throw new Error(`${caminho}: HTTP ${r.status} ${(await r.text()).slice(0, 300)}`);
      await espera(300); // limite de 4 pedidos por segundo
      return r.json();
    }
    throw new Error(`${caminho}: sem resposta depois de várias tentativas`);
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

  const paises = [];
  for (const p of await lista('/stats/locations')) {
    const cod = String(p.id || '').toUpperCase();
    if (!p.count || !cod) continue;
    let regioes = [];
    try {
      const pref = new RegExp('^' + String(p.name || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*[,:–-]\\s*');
      regioes = (await lista(`/stats/locations/${encodeURIComponent(p.id)}`))
        .map(r => ({ nome: String(r.name || '').replace(pref, '').trim(), n: r.count || 0 }))
        .filter(r => r.nome && r.n && !/^(unknown|\(unknown\)|desconhecid)/i.test(r.nome));
    } catch (e) { aviso(`regiões de ${cod}: ${e.message}`); }
    paises.push({ cod, nome: p.name || cod, n: p.count, regioes });
  }
  paises.sort((a, b) => b.n - a.n);

  const soma = paises.reduce((t, c) => t + c.n, 0);
  let total = soma;
  try {
    const t = await api('/stats/total');
    total = Math.max(soma, Number(t.total) || 0);
  } catch (e) { console.log(`total geral indisponível (${e.message}); uso a soma dos países`); }

  const dados = { desde: DESDE, visitantes: total, paises };
  let anterior = null;
  try { if (existsSync('visitas.json')) anterior = JSON.parse(readFileSync('visitas.json', 'utf8')); } catch (e) { aviso('visitas.json anterior ilegível: ' + e.message); }
  const conferido = new Date().toISOString();
  if (anterior) {
    const { atualizado, conferido: c0, ...resto } = anterior;
    if (JSON.stringify(resto) === JSON.stringify(dados)) {
      // sem visitas novas: só renova a data da conferência, uma vez por dia, para o painel saber que a rotina está viva
      if (String(c0 || atualizado || '').slice(0, 10) === conferido.slice(0, 10)) { console.log('Sem mudanças.'); return; }
      writeFileSync('visitas.json', JSON.stringify({ atualizado, conferido, ...dados }, null, 1) + '\n');
      console.log('Sem visitas novas; data da conferência renovada.');
      return;
    }
  }
  writeFileSync('visitas.json', JSON.stringify({ atualizado: conferido, conferido, ...dados }, null, 1) + '\n');
  console.log(`visitas.json: ${dados.visitantes} visitantes, ${paises.length} países.`);
}

main().catch(e => { erro(e?.message || e); process.exit(1); });
