const { createClient } = window.supabase;
const C = window.CONFIG;
const sb = createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);

const ABAS = [
  ["pago", "Pagos (desenhar)"], ["revisao", "Para revisar"], ["gerando", "Gerando"], ["aprovado", "Aprovados (entregar)"],
  ["erro", "Com erro"], ["entregue", "Entregues"], ["aguardando_pagamento", "Sem pagamento"],
];
let abaAtual = null;
let pedidos = [];
const urls = new Map();
// Sobrevivem quando a lista se atualiza: texto de alteração e miniatura escolhida, por pedido.
const rascunhos = new Map();
const selecionadas = new Map();
const versoesAbertas = new Set();

// Cada imagem é baixada uma vez só e fica guardada no navegador (o arquivo de um caminho nunca muda).
const GUARDADAS = "imagens-v1";
const prontas = new Map();
const chaveImagem = (bucket, path) => location.origin + "/_imagem/" + bucket + "/" + path;
const abrirGuardadas = () => (window.caches ? caches.open(GUARDADAS).catch(() => null) : null);

async function buscarImagem(bucket, path) {
  const k = chaveImagem(bucket, path), guardadas = await abrirGuardadas();
  const tem = await guardadas?.match(k);
  if (tem) return URL.createObjectURL(await tem.blob());
  const { data } = await sb.storage.from(bucket).createSignedUrl(path, 3600);
  if (!data?.signedUrl) throw new Error("sem link");
  const r = await fetch(data.signedUrl);
  if (!r.ok) throw new Error("não baixou");
  const blob = await r.blob();
  await guardadas?.put(k, new Response(blob, { headers: { "Content-Type": blob.type } })).catch(() => {});
  return URL.createObjectURL(blob);
}

function imagem(bucket, path) {
  const k = bucket + "/" + path;
  if (!urls.has(k)) {
    const busca = buscarImagem(bucket, path).then((u) => { prontas.set(k, u); return u; });
    busca.catch(() => urls.delete(k)); // falhou: tenta de novo na próxima
    urls.set(k, busca);
  }
  return urls.get(k);
}

async function esquecerImagens(p) {
  const guardadas = await abrirGuardadas();
  const lista = [["fotos", p.foto_path], ...(p.versoes || []).map((v) => ["desenhos", v.path])];
  for (const [b, c] of lista) await guardadas?.delete(chaveImagem(b, c));
}

// Só carrega a imagem quando ela chega perto da tela.
async function mostrar(img) {
  const { bucket, path } = img.dataset;
  try {
    const u = await imagem(bucket, path);
    if (img.dataset.path === path) img.src = u;
  } catch (e) { img.title = "não carregou, atualize a página"; }
}
const visiveis = new IntersectionObserver((es) => es.forEach((e) => {
  if (e.isIntersecting) { visiveis.unobserve(e.target); mostrar(e.target); }
}), { rootMargin: "200px" });
function prepararImagens(el) {
  el.querySelectorAll("img[data-path]").forEach((img) => {
    const u = prontas.get(img.dataset.bucket + "/" + img.dataset.path);
    if (u) img.src = u; else visiveis.observe(img);
  });
}

async function carregar() {
  const { data, error } = await sb.from("pedidos").select("*").order("criado_em", { ascending: false }).limit(300);
  if (error) { alert("Erro ao carregar: " + error.message); return; }
  pedidos = data;
  if (!abaAtual) abaAtual = pedidos.some((p) => p.status === "pago") ? "pago" : "revisao";
  desenharAbas(); await desenharLista();
}

function desenharAbas() {
  const el = document.getElementById("abas");
  el.innerHTML = "";
  for (const [st, nome] of ABAS) {
    const n = pedidos.filter((p) => p.status === st).length;
    const b = document.createElement("button");
    b.className = "aba" + (st === abaAtual ? " ativa" : "");
    b.innerHTML = nome + (n ? ` <b>${n}</b>` : "");
    b.onclick = () => { abaAtual = st; desenharAbas(); desenharLista(); };
    el.appendChild(b);
  }
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function custoTexto(p) {
  const vs = p.versoes || [];
  const sem = vs.filter((v) => v.custo == null).length;
  if (!vs.length && !Number(p.custo_usd)) return "";
  const total = Number(p.custo_usd || 0);
  const partes = [];
  if (total || !sem) partes.push(`US$ ${total.toFixed(2)}`);
  if (sem) partes.push(`${sem} ${sem > 1 ? "versões" : "versão"} sem registro`);
  return `<p title="custo deste desenho">💸 custo: ${partes.join(" + ")}</p>`;
}

async function desenharLista() {
  const lista = document.getElementById("lista");
  const doStatus = pedidos.filter((p) => p.status === abaAtual);
  if (!doStatus.length) { lista.innerHTML = `<p class="cartao" style="text-align:center">Nada por aqui. 🐾</p>`; return; }
  lista.innerHTML = "";
  for (const p of doStatus) {
    const card = document.createElement("div");
    card.className = "cartao pedido-card";
    const desenho = p.desenho_path;
    const versoes = p.versoes || [];
    const sel = versoes.find((v) => v.path === selecionadas.get(p.id));
    const naTela = { path: sel ? sel.path : desenho };
    // Entregue: as outras versões só aparecem (e só são baixadas) quando pedir.
    const esconder = p.status === "entregue" && !versoesAbertas.has(p.id);
    card.innerHTML = `
      <div><img class="foto" data-bucket="fotos" data-path="${esc(p.foto_path)}" alt="foto" title="abrir em tamanho real" style="cursor:zoom-in;min-height:120px"><small>foto original</small></div>
      <div>
        <div class="desenho">${desenho ? `<img data-bucket="desenhos" data-path="${esc(naTela.path)}" alt="desenho" title="abrir em tamanho real" style="cursor:zoom-in;min-height:200px">` :
          (p.status === "gerando" ? "⏳ gerando… (~1 min)" : p.status === "pago" ? "💰 pago, falta desenhar: escreva a piada aí do lado e clique 🎨 Desenhar" : "sem desenho ainda")}</div>
        ${versoes.length > 1 && esconder ? `<button class="aba ver-versoes" style="margin-top:8px">ver as ${versoes.length} versões</button>` : versoes.length > 1 ? `<div class="versoes">${versoes.map((v, i) =>
          `<img data-bucket="desenhos" style="min-height:70px" title="versão ${i + 1}${v.auto ? ' (correção)' : ''}${v.custo != null ? ' · US$ ' + Number(v.custo).toFixed(3) : ''}${v.alteracao ? ': ' + esc(v.alteracao) : ''}" data-path="${esc(v.path)}"
            class="${v.path === naTela.path ? "escolhida" : ""}">`).join("")}</div>` : ""}
      </div>
      <div class="info">
        <p><span class="status s-${p.status}">${p.status.replace("_", " ")}</span>
          ${p.moeda === "USD" ? `<span class="moeda usd">US$ · Stripe · inglês</span>` : `<span class="moeda brl">R$ · Mercado Pago</span>`}</p>
        <p><b>${esc(p.nome_pet)}</b></p>
        ${p.email ? `<p>✉️ <a href="mailto:${esc(p.email)}">${esc(p.email)}</a></p>` : ""}
        ${p.instagram ? `<p>📷 <a href="https://instagram.com/${esc(p.instagram)}" target="_blank">@${esc(p.instagram)}</a></p>` : ""}
        ${p.observacoes ? `<p>📝 ${esc(p.observacoes)}</p>` : ""}
        ${p.ultima_alteracao ? `<p>🔁 última alteração: ${esc(p.ultima_alteracao)}</p>` : ""}
        ${p.erro ? `<p style="color:#c0392b">⚠️ ${esc(p.erro)}</p>` : ""}
        ${p.mp_payment_id === "manual" ? `<p>⚡ liberado sem pagamento</p>` : ""}
        ${custoTexto(p)}
        <p><small>${new Date(p.criado_em).toLocaleString("pt-BR")} · ${p.moeda === "USD" ? "US$" : "R$"} ${Number(p.valor).toFixed(2)}</small></p>
        <div class="acoes"></div>
      </div>`;
    const acoes = card.querySelector(".acoes");
    const botao = (txt, cls, fn) => { const b = document.createElement("button"); b.className = "botao " + cls; b.textContent = txt; b.onclick = fn; acoes.appendChild(b); };

    // Versão na tela: começa na atual; clicar numa miniatura troca. Baixar e Aprovar usam ela.
    let escolhida = naTela;
    if (p.status === "revisao") botao("✅ Aprovar esta versão", "", () => acao("aprovar", p, undefined, escolhida.path));
    if (["revisao", "erro", "aprovado", "pago"].includes(p.status)) {
      const ta = document.createElement("textarea");
      ta.placeholder = desenho ? "O que mudar. Detalhe (pata faltando, língua, cor): Corrigir. Pose/patas no lugar errado: Desenhar do zero, dizendo como deve ficar"
        : "A piada do desenho: o traço marcante, o exagero, a cara, a pose. Vazio = desenho livre";
      ta.value = rascunhos.get(p.id) || "";
      ta.oninput = () => rascunhos.set(p.id, ta.value);
      acoes.appendChild(ta);
      if (desenho) botao("🩹 Corrigir esta versão", "amarelo", () => {
        if (!ta.value.trim()) { ta.focus(); ta.placeholder = "Escreva o que corrigir nesta versão"; return; }
        acao("regerar", p, ta.value, escolhida.path);
      });
      botao(desenho ? "🔁 Desenhar do zero" : "🎨 Desenhar", "", () => acao("regerar", p, ta.value, undefined, true));
    }
    if (desenho) botao("⬇️ Baixar esta versão (fundo branco)", "amarelo", () => baixar(escolhida.path, p));
    if (p.status === "aprovado") botao("📬 Marcar como entregue", "", () => acao("entregue", p));
    // Dois cliques: o primeiro só arma o botão por 4 s, o segundo confirma.
    const confirmar = (txt, cls, nome, versao) => botao(txt, cls, function () {
      if (!this.armado) {
        this.textContent = "Clique de novo pra confirmar";
        this.armado = setTimeout(() => { this.armado = null; this.textContent = txt; }, 4000);
        return;
      }
      clearTimeout(this.armado); this.disabled = true; this.textContent = "Aguarde…";
      acao(nome, p, undefined, versao === undefined ? undefined : versao());
    });
    if (p.status === "aguardando_pagamento") {
      if (p.mp_preference_id) botao("🔗 Copiar link de pagamento", "", async function () {
        await navigator.clipboard.writeText(linkPagamento(p.mp_preference_id));
        this.textContent = "Copiado ✔"; setTimeout(() => this.textContent = "🔗 Copiar link de pagamento", 2500);
      });
      confirmar("💰 Marcar como pago (Pix direto)", "amarelo", "liberar");
    }
    if (versoes.length > 1 && p.status !== "gerando") confirmar("🗑️ Excluir esta versão", "perigo", "excluir_versao", () => escolhida.path);
    confirmar(p.status === "aguardando_pagamento" ? "🗑️ Excluir pedido" : "🗑️ Excluir pedido (não estorna o pagamento)", "perigo", "excluir");

    // Clicar no desenho grande abre a versão da tela em tamanho real, em outra aba.
    const grande = card.querySelector(".desenho img");
    const abrir = async (bucket, path) => {
      try { window.open(await imagem(bucket, path), "_blank"); } catch (e) { alert("Não deu pra abrir a imagem."); }
    };
    if (grande) grande.onclick = () => abrir("desenhos", escolhida.path);
    card.querySelector(".foto").onclick = () => abrir("fotos", p.foto_path);
    const ver = card.querySelector(".ver-versoes");
    if (ver) ver.onclick = () => { versoesAbertas.add(p.id); desenharLista(); };
    card.querySelectorAll(".versoes img").forEach((img) => img.onclick = () => {
      escolhida = { path: img.dataset.path };
      grande.dataset.path = img.dataset.path;
      mostrar(grande);
      selecionadas.set(p.id, img.dataset.path);
      card.querySelectorAll(".versoes img").forEach((o) => o.classList.toggle("escolhida", o === img));
    });
    lista.appendChild(card);
    prepararImagens(card);
  }
}

async function acao(nome, p, alteracao, versao, zero) {
  const { data: { session } } = await sb.auth.getSession();
  const r = await fetch(C.SUPABASE_URL + "/functions/v1/admin-acao", {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: C.SUPABASE_ANON_KEY, Authorization: "Bearer " + session.access_token },
    body: JSON.stringify({ acao: nome, pedido: p.id, alteracao, versao, zero }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { alert(j.erro || "Falhou"); return carregar(); }
  if (nome === "excluir") await esquecerImagens(p);
  rascunhos.delete(p.id); selecionadas.delete(p.id);
  if (nome === "regerar") abaAtual = "gerando";
  if (nome === "liberar") abaAtual = "pago";
  await carregar();
}

// Baixar: fundo branco, cor e nitidez acertadas, PNG.
const AJUSTE = {
  contraste: 1.02, brilho: 1, nitidez: 0.6, granulado: 2,
  quente: { r: 6, g: -1, b: -4 }, saturacao: 1.08,
  papel: { de: 236, ate: 248, cor: 16 },
  fundoPuro: false,
};

function novaTela(w, h) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d", { colorSpace: "srgb", willReadFrequently: true });
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
  return [c, ctx];
}

function redimensionar(origem, w, h) {
  let atual = origem, cw = origem.width, ch = origem.height;
  while (cw !== w || ch !== h) {
    const nw = cw > w ? Math.max(w, Math.round(cw / 2)) : w;
    const nh = ch > h ? Math.max(h, Math.round(ch / 2)) : h;
    const [c, ctx] = novaTela(nw, nh);
    ctx.drawImage(atual, 0, 0, nw, nh);
    atual = c; cw = nw; ch = nh;
  }
  return atual;
}

function ajustarPixels(ctx, w, h, ref) {
  const dados = ctx.getImageData(0, 0, w, h), px = dados.data, orig = new Uint8ClampedArray(px);
  const { contraste, brilho, nitidez, granulado, quente, saturacao, papel } = AJUSTE;
  const sorteio = () => Math.round((Math.random() * 2 - 1) * granulado);
  const tom = (v) => (v - 255) * contraste + 255 + (v < 250 ? brilho : 0);
  const entre = (v) => Math.min(1, Math.max(0, v));
  const c = [0, 0, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      for (let k = 0; k < 3; k++) {
        let soma = 0, n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy; if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx; if (xx < 0 || xx >= w) continue;
            soma += orig[(yy * w + xx) * 4 + k]; n++;
          }
        }
        const v = orig[i + k];
        c[k] = tom(v + (v - soma / n) * nitidez);
      }
      const lum = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
      const peso = entre((250 - lum) / 30) * entre(lum / 120);
      c[0] += quente.r * peso; c[1] += quente.g * peso; c[2] += quente.b * peso;
      for (let k = 0; k < 3; k++) c[k] = lum + (c[k] - lum) * (1 + (saturacao - 1) * peso);
      const min = Math.min(c[0], c[1], c[2]), max = Math.max(c[0], c[1], c[2]);
      let branco = max - min <= papel.cor ? entre((min - papel.de) / (papel.ate - papel.de)) : 0;
      branco = branco * branco * (3 - 2 * branco);
      for (let k = 0; k < 3; k++) {
        const g = branco < 1 ? sorteio() * (1 - branco) : 0;
        px[i + k] = c[k] + (255 - c[k]) * branco + g;
      }
      px[i + 3] = 255;
      if (px[i] === ref[i] && px[i + 1] === ref[i + 1] && px[i + 2] === ref[i + 2]) {
        if (px[i] === 255 && px[i + 1] === 255 && px[i + 2] === 255) {
          if (!AJUSTE.fundoPuro) px[i] = px[i + 1] = px[i + 2] = 254;
          continue;
        }
        const k = Math.floor(Math.random() * 3);
        px[i + k] = px[i + k] >= 128 ? px[i + k] - 1 : px[i + k] + 1;
      }
    }
  }
  ctx.putImageData(dados, 0, 0);
}

async function reconstruir(url) {
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) throw new Error("não consegui baixar a imagem");
  const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: "default", premultiplyAlpha: "none" });
  const w = bmp.width, h = bmp.height;
  const [base, bctx] = novaTela(w, h);
  bctx.fillStyle = "#fff"; bctx.fillRect(0, 0, w, h); bctx.drawImage(bmp, 0, 0);
  bmp.close?.();
  const ref = bctx.getImageData(0, 0, w, h).data;
  const [grande, gctx] = novaTela(w * 2, h * 2);
  gctx.drawImage(base, 0, 0, w * 2, h * 2);
  const final = redimensionar(grande, w, h);
  const fctx = final.getContext("2d", { colorSpace: "srgb", willReadFrequently: true });
  ajustarPixels(fctx, w, h, ref);
  return await new Promise((ok, erro) => final.toBlob((b) => b ? ok(b) : erro(new Error("falhou ao salvar o PNG")), "image/png"));
}

async function baixar(path, p) {
  try {
    const url = await imagem("desenhos", path);
    const blob = await reconstruir(url);
    const a = document.createElement("a");
    a.download = `${p.idioma === "en" ? "mypetisugly" : "meupettafeio"}-${p.nome_pet.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${p.id.slice(0, 6)}.png`;
    a.href = URL.createObjectURL(blob); a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  } catch (e) { alert("Não deu pra baixar: " + e.message); }
}

const linkPagamento = (pref) => "https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=" + pref;

// Pedido do Direct: usa a mesma função do site (foto + preferência do Mercado Pago), só que sem e-mail obrigatório.
const novo = document.getElementById("novo");
document.getElementById("abrir-novo").onclick = () => { novo.hidden = !novo.hidden; };
novo.onsubmit = async (e) => {
  e.preventDefault();
  const erro = document.getElementById("novo-erro"), ok = document.getElementById("novo-ok");
  const enviar = novo.querySelector("button[type=submit]");
  erro.textContent = ""; ok.hidden = true;
  const dados = new FormData(novo);
  dados.set("instagram", String(dados.get("instagram") || "").trim().replace(/^@+/, ""));
  enviar.disabled = true; enviar.textContent = "Criando…";
  try {
    const { data: { session } } = await sb.auth.getSession();
      const r = await fetch(C.SUPABASE_URL + "/functions/v1/criar-pedido", {
        method: "POST", headers: { apikey: C.SUPABASE_ANON_KEY, Authorization: "Bearer " + session.access_token }, body: dados,
      });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.pagamento_url) throw new Error(j.erro || "Falhou");
    document.getElementById("novo-msg").value = `Recebi a foto! 🖍️ Pra fechar o pedido do desenho de ${dados.get("nome_pet")} é só pagar por aqui (R$ 15, Pix ou cartão):
${j.pagamento_url}

Assim que cair o pagamento eu começo, e em até 2 dias úteis te mando o desenho aqui no Direct 😉`;
    ok.hidden = false;
    novo.querySelectorAll("input, textarea:not(#novo-msg)").forEach((el) => el.value = "");
    abaAtual = "aguardando_pagamento"; await carregar();
  } catch (err) { erro.textContent = err.message; }
  enviar.disabled = false; enviar.textContent = "Criar pedido e gerar link de pagamento";
};
document.getElementById("novo-copiar").onclick = async function () {
  await navigator.clipboard.writeText(document.getElementById("novo-msg").value);
  this.textContent = "Copiado ✔"; setTimeout(() => this.textContent = "📋 Copiar mensagem", 2500);
};

async function iniciar() {
  const { data: { session } } = await sb.auth.getSession();
  document.getElementById("login").hidden = !!session;
  document.getElementById("painel").hidden = !session;
  if (session) { await carregar(); setInterval(() => {
    // Não atualiza enquanto você digita (a lista é redesenhada e o cursor sairia do campo).
    const ativo = document.activeElement;
    if (ativo && ["TEXTAREA", "INPUT"].includes(ativo.tagName)) return;
    carregar();
  }, 20000); }
}

document.getElementById("login").onsubmit = async (e) => {
  e.preventDefault();
  const { error } = await sb.auth.signInWithPassword({
    email: document.getElementById("l-email").value, password: document.getElementById("l-senha").value,
  });
  if (error) document.getElementById("l-erro").textContent = "Login inválido.";
  else location.reload();
};
document.getElementById("sair").onclick = async () => { await sb.auth.signOut(); await window.caches?.delete(GUARDADAS); location.reload(); };
iniciar();
