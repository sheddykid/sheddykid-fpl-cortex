export const playersPage = `
  <section id="page-view-players" class="page-view" hidden>
    <section class="content-card">
      <form id="players-search-form" class="filter-form">
        <label>Search<input id="player-search" type="search" placeholder="Player or club" /></label>
        <label>Position<select id="player-position"><option value="">All positions</option><option value="goalkeeper">Goalkeeper</option><option value="defender">Defender</option><option value="midfielder">Midfielder</option><option value="forward">Forward</option></select></label>
        <label>Club<select id="player-team"><option value="">All clubs</option></select></label>
        <label>Availability<select id="player-availability"><option value="all">Any status</option><option value="available">Available</option><option value="doubtful">Doubtful</option><option value="unavailable">Unavailable</option></select></label>
        <label>Sort by<select id="player-sort"><option value="points">Total points</option><option value="form">Form</option><option value="price">Price</option><option value="ownership">Ownership</option><option value="minutes">Minutes</option></select></label>
        <button class="button button-primary" type="submit">Search players</button>
      </form>
    </section>
    <section class="content-card page-card">
      <div class="card-heading"><div><p class="eyebrow">PLAYER POOL</p><h3 id="player-results-title">All FPL players</h3></div><span id="player-page-label" class="muted small"></span></div>
      <div class="table-wrap">
        <table>
          <thead><tr>
            <th><button class="sort-heading" data-player-sort-field="name" type="button">Player</button></th>
            <th><button class="sort-heading" data-player-sort-field="team" type="button">Club</button></th>
            <th><button class="sort-heading" data-player-sort-field="position" type="button">Position</button></th>
            <th><button class="sort-heading" data-player-sort-field="price" type="button">Price</button></th>
            <th><button class="sort-heading" data-player-sort-field="points" type="button">Points</button></th>
            <th>DEFCON pts</th>
            <th><button class="sort-heading" data-player-sort-field="form" type="button">Form</button></th>
            <th><button class="sort-heading" data-player-sort-field="minutes" type="button">Minutes</button></th>
            <th><button class="sort-heading" data-player-sort-field="bonus" type="button">Bonus</button></th>
            <th><button class="sort-heading" data-player-sort-field="ownership" type="button">Selected</button></th>
            <th>Watchlist</th>
          </tr></thead>
          <tbody id="players-body"></tbody>
        </table>
      </div>
      <div class="pagination"><button id="players-prev" class="button button-quiet" type="button">Previous</button><button id="players-next" class="button button-quiet" type="button">Next</button></div>
    </section>
  </section>
`;
