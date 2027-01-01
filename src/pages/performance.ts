export const performancePage = `
  <section id="page-view-performance" class="page-view" hidden>
    <section class="content-card page-card recommendation-performance-card">
      <div class="card-heading"><div><p class="eyebrow">CORTEX RECOMMENDATION TRACKER</p><h3>How our recommendations performed</h3></div><span id="recommendation-performance-status" class="muted small">Loading saved recommendations…</span></div>
      <p class="muted">Recommendations saved before each deadline are scored against actual FPL returns.</p>
      <div class="stat-grid">
        <article class="stat-card"><span class="stat-label">Gameweeks tracked</span><strong id="recommendation-weeks">—</strong></article>
        <article class="stat-card"><span class="stat-label">Average recommended XI</span><strong id="recommendation-average-xi">—</strong></article>
        <article class="stat-card"><span class="stat-label">Average captain return</span><strong id="recommendation-average-captain">—</strong></article>
        <article class="stat-card"><span class="stat-label">Chip matches</span><strong id="recommendation-chip-matches">—</strong></article>
      </div>
      <div class="table-wrap"><table><thead><tr><th>GW</th><th>Formation</th><th>Recommended XI pts</th><th>Captain return</th><th>Bench pts</th><th>Auto subs</th><th>Chip recommended</th><th>Chip used</th><th>Evaluation</th></tr></thead><tbody id="recommendation-performance-body"></tbody></table></div>
      <p class="table-note">XI points include formation-valid automatic substitutions, the captain multiplier and the recommended chip effect. Bench points are shown separately unless Bench Boost is recommended.</p>
      <div class="card-heading historical-review-heading"><div><p class="eyebrow">TRANSFER RECOMMENDATIONS</p><h3>Recommended transfers · actual returns</h3></div><span id="historical-transfer-review-status" class="muted small">Loading transfer results…</span></div>
      <p class="muted">Incoming and outgoing players are compared by their actual points in each completed gameweek.</p>
      <div class="table-wrap"><table><thead><tr><th>GW / rank</th><th>Player out</th><th>Player in</th><th>Out pts</th><th>In pts</th><th>Difference</th><th>Transfer</th></tr></thead><tbody id="historical-transfer-review-body"></tbody></table></div>
    </section>
    <section class="content-card page-card">
      <div class="card-heading"><div><p class="eyebrow">AUTOMATIC MANAGER REVIEW</p><h3>What your actual FPL team did</h3></div><span id="manager-review-status" class="muted small">Waiting for completed gameweeks</span></div>
      <div id="manager-review-content" class="manager-review-content"><p class="muted">Loading completed-gameweek analysis…</p></div>
    </section>
    <section class="content-card fpl-trend-widget">
      <div class="card-heading"><div><p class="eyebrow">SEASON PERFORMANCE</p><h3>FPL trend</h3></div></div>
      <div id="fpl-trend-panel" class="fpl-trend-panel" aria-live="polite">
        <div id="fpl-trend-loading" class="fpl-trend-loading">Loading your FPL history…</div>
        <div id="fpl-trend-error" class="fpl-trend-error" role="alert" hidden></div>
        <div id="fpl-trend-content" hidden><div id="fpl-trend-chart" class="fpl-trend-chart-wrap"></div></div>
      </div>
    </section>
    <section class="content-card data-confidence-card">
      <div class="card-heading"><div><p class="eyebrow">DATA CONFIDENCE</p><h3>Source freshness</h3></div></div>
      <div class="confidence-grid">
        <div><span>Manager sync</span><strong id="confidence-sync-status" class="confidence-status">—</strong><small id="confidence-sync-time">—</small></div>
        <div><span>Squad snapshot</span><strong id="confidence-snapshot-status" class="confidence-status">—</strong><small id="confidence-snapshot-time">—</small></div>
        <div><span>Injury monitor</span><strong id="confidence-monitor-status" class="confidence-status">—</strong><small id="confidence-monitor-time">—</small></div>
      </div>
      <p id="confidence-note" class="table-note"></p>
    </section>
    <section class="content-card page-card">
      <div class="card-heading"><div><p class="eyebrow">RECENT RETURNS</p><h3>Gameweek points</h3></div><span id="performance-sample-note" class="muted small"></span></div>
      <div id="performance-chart" class="performance-chart" aria-label="Points by gameweek"></div>
    </section>
    <div class="stat-grid">
      <article class="stat-card"><span class="stat-label">Gameweeks reviewed</span><strong id="performance-weeks">—</strong></article>
      <article class="stat-card"><span class="stat-label">Average points</span><strong id="performance-average">—</strong></article>
      <article class="stat-card"><span class="stat-label">Bench points</span><strong id="performance-bench">—</strong></article>
      <article class="stat-card"><span class="stat-label">Transfer hit cost</span><strong id="performance-hits">—</strong></article>
    </div>
    <section class="content-card page-card">
      <div class="card-heading"><div><p class="eyebrow">GAMEWEEK BREAKDOWN</p><h3>Results and rank movement</h3></div></div>
      <div class="table-wrap"><table><thead><tr><th>GW</th><th>Points</th><th>Bench</th><th>Transfers</th><th>Hit</th><th>Overall rank</th><th>Rank change*</th></tr></thead><tbody id="performance-body"></tbody></table></div>
      <p id="performance-rank-change" class="table-note"></p>
      <p class="table-note">Positive rank change means your numerical overall rank improved.</p>
    </section>
    <section class="content-card page-card">
      <div class="card-heading"><div><p class="eyebrow">OFFICIAL FPL ACTIVITY</p><h3>Actual transfers made</h3></div></div>
      <div class="table-wrap"><table><thead><tr><th>GW</th><th>Chip used</th><th>Date</th><th>Player out</th><th>Player in</th><th>Sell value</th><th>Purchase price</th></tr></thead><tbody id="actual-transfers-body"></tbody></table></div>
      <div class="pagination"><button id="actual-transfers-prev" class="button button-quiet" type="button" disabled>Previous</button><span id="actual-transfers-page-label" class="muted small">Page 1 of 1</span><button id="actual-transfers-next" class="button button-quiet" type="button" disabled>Next</button></div>
    </section>
  </section>
`;
