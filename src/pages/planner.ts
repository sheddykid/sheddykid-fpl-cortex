export const plannerPage = `
  <section id="page-view-planner" class="page-view" hidden>
    <section class="planner-deadline" aria-live="polite">
      <div class="planner-deadline-copy">
        <span class="planner-deadline-eyebrow">GAMEWEEK DEADLINE</span>
        <strong id="planner-deadline-gameweek">Gameweek —</strong>
        <span id="planner-deadline-time">Checking official FPL deadline…</span>
      </div>
      <div class="planner-deadline-right">
        <span class="planner-deadline-icon" aria-hidden="true">◷</span>
        <div id="planner-deadline-countdown" class="planner-deadline-countdown" aria-label="Countdown to next gameweek deadline" hidden></div>
      </div>
    </section>
    <div class="stat-grid planner-stats">
      <article class="stat-card"><span class="stat-label">Free transfers</span><strong id="plan-free-transfers">—</strong></article>
      <article class="stat-card"><span class="stat-label">Recommended formation</span><strong id="plan-formation">—</strong></article>
      <article class="stat-card"><span class="stat-label">Team bank</span><strong id="plan-bank">—</strong></article>
      <article class="stat-card"><span class="stat-label">Recommended chip</span><strong id="plan-recommended-chip">—</strong></article>
    </div>
    <div class="content-grid">
      <section class="content-card captain-feature">
        <div class="card-heading"><div><p class="eyebrow">CAPTAIN PICK</p><h3 id="plan-captain">Loading…</h3></div><span class="score-badge" id="captain-score">—</span></div>
        <p id="plan-vice" class="muted"></p>
        <ol id="captain-shortlist" class="insight-list"></ol>
      </section>
      <section class="content-card">
        <div class="card-heading"><div><p class="eyebrow">METHOD</p><h3>How the score works</h3></div></div>
        <p id="plan-method" class="method-note"></p>
        <ul id="plan-notes" class="insight-list insight-list-plain"></ul>
      </section>
    </div>
    <section class="content-card page-card">
      <div class="card-heading"><div><p class="eyebrow">RECOMMENDED XI</p><h3>Starting lineup</h3></div></div>
      <div class="table-wrap"><table><thead><tr><th>Player</th><th>Position</th><th>Club</th><th>Fixture</th><th>FDR</th><th>Score</th><th>Availability</th></tr></thead><tbody id="starting-xi-body"></tbody></table></div>
    </section>
    <section class="content-card page-card">
      <div class="card-heading"><div><p class="eyebrow">BENCH ORDER</p><h3>Substitutes</h3></div></div>
      <div class="table-wrap"><table><thead><tr><th>Order</th><th>Player</th><th>Position</th><th>Club</th><th>Score</th><th>Availability</th></tr></thead><tbody id="bench-body"></tbody></table></div>
    </section>
    <section class="content-card page-card">
      <div class="card-heading"><div><p class="eyebrow">TRANSFER IDEAS</p><h3>Affordable one-transfer options</h3></div></div>
      <div class="table-wrap"><table><thead><tr><th>Out</th><th>In</th><th>Sell price</th><th>Score gain</th><th>Next fixture</th><th>FDR</th></tr></thead><tbody id="planner-transfer-body"></tbody></table></div>
    </section>
    <section class="content-card page-card">
      <div class="card-heading"><div><p class="eyebrow">TEAM DIFFERENTIALS</p><h3>Recommended differentials for your squad</h3></div></div>
      <div class="table-wrap"><table><thead><tr><th>Replace</th><th>Differential</th><th>Ownership</th><th>Price</th><th>Score edge</th><th>Next fixture</th></tr></thead><tbody id="planner-differentials-body"></tbody></table></div>
    </section>
    <details class="content-card evidence-card">
      <summary>Evidence coverage and limitations</summary>
      <div id="evidence-coverage" class="coverage-grid"></div>
    </details>
  </section>
`;
