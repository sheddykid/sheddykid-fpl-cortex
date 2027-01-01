export const rankPage = `
  <section id="page-view-rank" class="page-view" hidden>
    <div class="stat-grid">
      <article class="stat-card"><span class="stat-label">Overall rank</span><strong id="rank-page-rank">—</strong></article>
      <article class="stat-card"><span class="stat-label">Overall points</span><strong id="rank-page-points">—</strong></article>
      <article class="stat-card"><span class="stat-label">Saved captain</span><strong id="saved-captain">—</strong><span id="saved-captain-note" class="stat-footnote"></span></article>
      <article class="stat-card"><span class="stat-label">Active chip</span><strong id="active-chip">—</strong></article>
    </div>
    <section class="content-card page-card">
      <div class="card-heading"><div><p class="eyebrow">CHIP HISTORY</p><h3>Used chips</h3></div></div>
      <ul id="used-chips" class="insight-list insight-list-plain"></ul>
    </section>
    <section class="content-card page-card">
      <div class="card-heading"><div><p class="eyebrow">CHIPS STILL AVAILABLE</p><h3>Unused chips</h3></div></div>
      <ul id="remaining-chips" class="insight-list insight-list-plain"><li class="muted">Loading chip availability…</li></ul>
    </section>
    <section class="content-card page-card">
      <div class="card-heading"><div><p class="eyebrow">CHIP PLANNING</p><h3>When to use your remaining chips</h3></div></div>
      <div id="chip-strategy-advice" class="chip-strategy-advice"><p class="muted">Evaluating chip opportunities…</p></div>
    </section>
  </section>
`;
