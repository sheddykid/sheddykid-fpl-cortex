export const transferLabPage = `
  <section id="page-view-transfer-lab" class="page-view" hidden>
    <section class="content-card">
      <div class="card-heading">
        <div>
          <p class="eyebrow">FPL LINEUP</p>
          <h3>Set your starting XI and bench</h3>
        </div>
      </div>
      <div class="transfer-lab-layout">
        <div id="transfer-pitch" class="transfer-pitch" aria-label="Your FPL starting lineup and substitutes"></div>
        <aside class="transfer-lab-controls">
          <p class="eyebrow">SELECTED PLAYER</p>
          <h3 id="transfer-lab-selected">Choose a player</h3>
          <p id="transfer-lab-selected-meta" class="muted"></p>
          <div class="lineup-actions">
            <button id="lineup-captain" class="button button-quiet" type="button" disabled>Captain</button>
            <button id="lineup-vice-captain" class="button button-quiet" type="button" disabled>Vice-captain</button>
            <button id="lineup-substitute" class="button button-quiet" type="button" disabled>Substitute</button>
            <button id="lineup-transfer" class="button button-quiet" type="button" disabled>Transfer</button>
          </div>
          <form id="transfer-lab-form" class="form-stack" hidden>
            <label for="transfer-lab-in">Replace with</label>
            <select id="transfer-lab-in" required disabled>
              <option value="">Choose a same-position player</option>
            </select>
            <label for="transfer-lab-bank">Bank (£m)</label>
            <input id="transfer-lab-bank" type="number" min="0" max="30" step="0.1" readonly />
            <button class="button button-primary" type="submit">Test transfer</button>
          </form>
          <button id="transfer-lab-export" class="button button-quiet" type="button">Export lineup</button>
          <div id="transfer-lab-result" class="transfer-result" role="status" aria-live="polite"></div>
        </aside>
      </div>
    </section>
  </section>
`;
