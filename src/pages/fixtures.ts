export const fixturesPage = `
  <section id="page-view-fixtures" class="page-view" hidden>
    <section class="content-card">
      <div class="card-heading"><div><p class="eyebrow">TARGET GAMEWEEK</p><h3 id="fixture-title">Upcoming fixtures</h3></div></div>
      <div class="table-wrap"><table><thead><tr><th>Home</th><th>FDR</th><th>Away</th><th>FDR</th><th>Kick-off</th><th>Status</th></tr></thead><tbody id="fixtures-body"></tbody></table></div>
    </section>
    <section class="content-card page-card">
      <div class="card-heading"><div><p class="eyebrow">SQUAD FIXTURES</p><h3>Upcoming run for your clubs</h3></div></div>
      <div class="table-wrap"><table><thead><tr><th>Club</th><th>GW</th><th>Opponent</th><th>Venue</th><th>FDR</th></tr></thead><tbody id="squad-fixtures-body"></tbody></table></div>
    </section>
    <section class="content-card page-card">
      <div class="card-heading"><div><p class="eyebrow">FIXTURE COVERAGE</p><h3>Squad clubs, next gameweeks</h3></div></div>
      <div class="table-wrap"><table><thead><tr><th>GW</th><th>Club</th><th>Fixtures</th></tr></thead><tbody id="chip-fixtures-body"></tbody></table></div>
    </section>
    <section class="content-card page-card">
      <div class="card-heading"><div><p class="eyebrow">PREMIER LEAGUE FORM</p><h3>Team form · last five completed matches</h3></div></div>
      <div class="table-wrap">
        <table>
          <thead><tr>
            <th><button class="sort-heading" data-team-form-sort="team" type="button">Club</button></th>
            <th><button class="sort-heading" data-team-form-sort="form" type="button">Last five</button></th>
            <th><button class="sort-heading" data-team-form-sort="goals" type="button">Goals F-A</button></th>
            <th><button class="sort-heading" data-team-form-sort="points" type="button">Points</button></th>
          </tr></thead>
          <tbody id="team-form-body"></tbody>
        </table>
      </div>
    </section>
  </section>
`;
