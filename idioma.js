// Língua do site: pt = Meu Pet Tá Feio (R$, Mercado Pago) / en = My Pet Is Ugly (US$, Stripe).
// Ordem: ?lang=en|pt no link (fica salvo; o da bio da @mypetisugly é ?lang=en) > bandeirinha clicada (fica salva)
// > língua do navegador ou fuso do Brasil (pt) > senão en.
// Os textos em inglês ficam no próprio HTML, do lado do português: data-en (conteúdo, aceita HTML) e
// data-en-<atributo> (alt, placeholder, aria-label, title). O português é o que já está escrito; ele é guardado na
// primeira troca pra dar pra voltar sem recarregar a página.
(function () {
  const ATRIBUTOS = ["alt", "placeholder", "aria-label", "title"];
  const valido = (l) => l === "en" || l === "pt";
  const guardar = (l) => { try { localStorage.setItem("idioma", l); } catch (e) { /* modo privado */ } };
  let salvo = null;
  try { salvo = localStorage.getItem("idioma"); } catch (e) { /* modo privado */ }
  const q = new URLSearchParams(location.search).get("lang");
  const nav = ((navigator.languages && navigator.languages[0]) || navigator.language || "pt").toLowerCase();
  // Brasileiro com o celular em inglês continua no português (R$ 15 no Pix): o fuso horário do aparelho entrega o país.
  let fuso = "";
  try { fuso = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) { /* navegador antigo */ }
  const noBrasil = /^America\/(Sao_Paulo|Araguaina|Bahia|Belem|Boa_Vista|Campo_Grande|Cuiaba|Eirunepe|Fortaleza|Maceio|Manaus|Noronha|Porto_Velho|Recife|Rio_Branco|Santarem)$/.test(fuso);
  let lang = valido(q) ? q : valido(salvo) ? salvo : nav.startsWith("pt") || noBrasil ? "pt" : "en";
  if (valido(q)) guardar(q);
  const ouvintes = [];

  function aplicar() {
    const en = lang === "en";
    document.documentElement.lang = en ? "en" : "pt-BR";
    document.querySelectorAll("[data-en]").forEach((el) => {
      if (el.dataset.pt === undefined) el.dataset.pt = el.innerHTML;
      el.innerHTML = en ? el.dataset.en : el.dataset.pt;
    });
    ATRIBUTOS.forEach((a) => document.querySelectorAll(`[data-en-${a}]`).forEach((el) => {
      if (!el.hasAttribute(`data-pt-${a}`)) el.setAttribute(`data-pt-${a}`, el.getAttribute(a) || "");
      el.setAttribute(a, el.getAttribute(`data-${en ? "en" : "pt"}-${a}`));
    }));
    document.querySelectorAll(".idioma [data-lang]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.lang === lang)));
    ouvintes.forEach((f) => f(lang));
  }

  window.IDIOMA = {
    get atual() { return lang; },
    /** Texto na língua atual: t("português", "english"). */
    t: (pt, en) => (lang === "en" ? en : pt),
    aplicar,
    aoTrocar: (f) => ouvintes.push(f),
  };

  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest(".idioma [data-lang]");
    if (!b || b.dataset.lang === lang) return;
    lang = b.dataset.lang;
    guardar(lang);
    // Se o link veio com ?lang=, acompanha a troca (senão um F5 voltaria pra língua do link).
    const u = new URL(location.href);
    if (u.searchParams.has("lang")) { u.searchParams.set("lang", lang); history.replaceState(null, "", u); }
    aplicar();
  });
})();
