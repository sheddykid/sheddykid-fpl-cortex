export const newsInboxPage = `
  <section id="page-view-news-inbox" class="page-view" hidden>
    <section class="content-card">
      <div class="card-heading"><div><p class="eyebrow">PLAYER NEWS</p><h3>News inbox</h3></div><span id="news-inbox-count" class="muted small">— items</span></div>
      <div class="news-inbox-toolbar">
        <label for="news-inbox-filter">Show</label>
        <select id="news-inbox-filter">
          <option value="all">Squad + watchlist + journalists</option>
          <option value="urgent">Urgent player news</option>
          <option value="owned">My squad</option>
          <option value="watchlist">Pinned watchlist</option>
        </select>
        <button id="news-inbox-refresh" class="button button-primary button-small" type="button">Refresh news</button>
      </div>
      <p id="news-inbox-updated" class="table-note">Waiting for latest feed…</p>
      <div id="news-inbox-change-summary" class="news-change-list"><p class="news-change-empty">Waiting for player updates…</p></div>
    </section>
  </section>
`;
