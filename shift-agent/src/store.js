/* D1 access for the shift agent. Every query is explicit; no dynamic SQL. */

function rowToLead(r) {
  if (!r) return null;
  let blockers = [];
  try { blockers = JSON.parse(r.blockers || '[]'); } catch { blockers = []; }
  return {
    ...r,
    blockers,
    budget: r.budget == null ? null : { amount: Number(r.budget), currency: r.currency || 'USD' },
  };
}

export function createStore(db) {
  if (!db) throw new Error('D1 binding DB is missing');
  return {
    /* ---------------- leads ---------------- */
    async insertLead(lead) {
      const res = await db.prepare(
        `INSERT OR IGNORE INTO agent_leads
         (id, source, external_id, url, title, body, lang, budget, currency, posted_at, found_at, score, fits, blockers, status, requires_owner, reason)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        lead.id, lead.source, lead.externalId, lead.url, lead.title, lead.body || '', lead.lang || 'en',
        lead.budget ? lead.budget.amount : null, lead.budget ? lead.budget.currency : null,
        lead.postedAt || null, lead.foundAt, lead.score || 0, lead.fits ? 1 : 0,
        JSON.stringify(lead.blockers || []), lead.status || 'new', lead.requiresOwner ? 1 : 0, lead.reason || '',
      ).run();
      return (res && res.meta && res.meta.changes > 0) ? 'inserted' : 'duplicate';
    },

    async getLead(id) {
      return rowToLead(await db.prepare('SELECT * FROM agent_leads WHERE id = ?').bind(id).first());
    },

    async updateLead(id, patch) {
      const allowed = ['status', 'reply_text', 'reply_lang', 'requires_owner', 'reason', 'score'];
      const sets = [];
      const args = [];
      for (const key of allowed) {
        if (Object.prototype.hasOwnProperty.call(patch, key)) {
          sets.push(`${key} = ?`);
          args.push(patch[key]);
        }
      }
      if (!sets.length) return;
      args.push(id);
      await db.prepare(`UPDATE agent_leads SET ${sets.join(', ')} WHERE id = ?`).bind(...args).run();
    },

    async listLeads(status, limit = 20) {
      const rows = status
        ? await db.prepare('SELECT * FROM agent_leads WHERE status = ? ORDER BY score DESC, found_at DESC LIMIT ?').bind(status, limit).all()
        : await db.prepare('SELECT * FROM agent_leads ORDER BY score DESC, found_at DESC LIMIT ?').bind(limit).all();
      return (rows.results || []).map(rowToLead);
    },

    async topLeads(limit = 3) {
      const rows = await db.prepare(
        `SELECT * FROM agent_leads
         WHERE status IN ('new', 'drafted', 'queued', 'needs_owner')
         ORDER BY score DESC, found_at DESC LIMIT ?`,
      ).bind(limit).all();
      return (rows.results || []).map(rowToLead);
    },

    /* ---------------- replies ---------------- */
    async insertReply(reply) {
      await db.prepare(
        `INSERT INTO agent_replies (id, lead_id, thread_id, text, lang, status, created_at, posted_at, posted_url, attempts, detail)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        reply.id, reply.leadId, reply.threadId || '', reply.text, reply.lang || 'en', reply.status || 'draft',
        reply.createdAt, reply.postedAt || null, reply.postedUrl || null, 0, '',
      ).run();
    },

    async getReply(id) {
      return db.prepare('SELECT * FROM agent_replies WHERE id = ?').bind(id).first();
    },

    async latestReplyForLead(leadId) {
      return db.prepare(
        'SELECT * FROM agent_replies WHERE lead_id = ? ORDER BY created_at DESC LIMIT 1',
      ).bind(leadId).first();
    },

    async listQueue(limit = 10) {
      const rows = await db.prepare(
        `SELECT r.*, l.url AS lead_url, l.title AS lead_title, l.source AS lead_source
         FROM agent_replies r JOIN agent_leads l ON l.id = r.lead_id
         WHERE r.status = 'queued' ORDER BY r.created_at ASC LIMIT ?`,
      ).bind(limit).all();
      return rows.results || [];
    },

    async markReply(id, status, detail, postedUrl) {
      await db.prepare(
        `UPDATE agent_replies SET status = ?, detail = ?, posted_at = ?, posted_url = ?, attempts = attempts + 1 WHERE id = ?`,
      ).bind(status, String(detail || '').slice(0, 500), status === 'posted' ? new Date().toISOString() : null, postedUrl || null, id).run();
    },

    async countPostedToday(day) {
      const r = await db.prepare(
        `SELECT COUNT(*) AS n FROM agent_replies WHERE status = 'posted' AND substr(posted_at, 1, 10) = ?`,
      ).bind(day).first();
      return (r && Number(r.n)) || 0;
    },

    async countQueuedToday(day) {
      const r = await db.prepare(
        `SELECT COUNT(*) AS n FROM agent_replies WHERE status = 'queued' AND substr(created_at, 1, 10) = ?`,
      ).bind(day).first();
      return (r && Number(r.n)) || 0;
    },

    async threadReplied(threadId) {
      if (!threadId) return false;
      const r = await db.prepare(
        `SELECT COUNT(*) AS n FROM agent_replies WHERE thread_id = ? AND status IN ('queued', 'posted')`,
      ).bind(threadId).first();
      return !!(r && Number(r.n));
    },

    /* ---------------- runs / events ---------------- */
    async recordRun(run) {
      await db.prepare(
        `INSERT INTO agent_runs (id, at, found, drafted, queued, needs_owner, errors)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).bind(run.id, run.at, run.found || 0, run.drafted || 0, run.queued || 0, run.needsOwner || 0, String(run.errors || '').slice(0, 1000)).run();
    },

    async lastRuns(limit = 6) {
      const rows = await db.prepare('SELECT * FROM agent_runs ORDER BY at DESC LIMIT ?').bind(limit).all();
      return rows.results || [];
    },

    /* ---------------- site checks ---------------- */
    async createSite(site) {
      await db.prepare(
        `INSERT INTO sitecheck_sites
         (id, url, host, email, token, verified, active, created_at, fail_streak, last_status)
         VALUES (?, ?, ?, ?, ?, 0, 1, ?, 0, 'unknown')`,
      ).bind(site.id, site.url, site.host, site.email, site.token, site.createdAt).run();
    },

    async getSiteByToken(token) {
      return db.prepare('SELECT * FROM sitecheck_sites WHERE token = ?').bind(token).first();
    },

    async findSiteByEmailHost(email, host) {
      return db.prepare('SELECT * FROM sitecheck_sites WHERE email = ? AND host = ?').bind(email, host).first();
    },

    async verifySite(token) {
      const res = await db.prepare('UPDATE sitecheck_sites SET verified = 1 WHERE token = ?').bind(token).run();
      return !!(res && res.meta && res.meta.changes > 0);
    },

    async listSitesToCheck(limit = 200) {
      const rows = await db.prepare(
        `SELECT * FROM sitecheck_sites WHERE active = 1 AND verified = 1 ORDER BY COALESCE(last_check_at, '') ASC LIMIT ?`,
      ).bind(limit).all();
      return rows.results || [];
    },

    async saveCheck(check) {
      await db.prepare(
        `INSERT INTO sitecheck_checks (site_id, at, ok, http_status, https_ok, latency_ms, ssl_days, blocklisted, detail)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(check.siteId, check.at, check.ok ? 1 : 0, check.httpStatus || null, check.httpsOk ? 1 : 0,
        check.latencyMs == null ? null : Math.round(check.latencyMs), check.sslDays == null ? null : check.sslDays,
        check.blocklisted ? 1 : 0, String(check.detail || '').slice(0, 500)).run();
    },

    async updateSiteAfterCheck(siteId, patch) {
      await db.prepare(
        `UPDATE sitecheck_sites SET last_check_at = ?, last_status = ?, last_ok_at = ?, fail_streak = ?, ssl_days = ? WHERE id = ?`,
      ).bind(patch.lastCheckAt, patch.lastStatus, patch.lastOkAt || null, patch.failStreak || 0, patch.sslDays == null ? null : patch.sslDays, siteId).run();
    },

    async markAlert(siteId) {
      await db.prepare('UPDATE sitecheck_sites SET last_alert_at = ? WHERE id = ?').bind(new Date().toISOString(), siteId).run();
    },

    async bumpRate(ip, day, limit) {
      const r = await db.prepare(
        `INSERT INTO agent_rate (ip, day, n) VALUES (?, ?, 1)
         ON CONFLICT(ip, day) DO UPDATE SET n = n + 1
         RETURNING n`,
      ).bind(ip, day).first();
      return (r && Number(r.n)) || 0;
    },

    async markWeekly(siteId) {
      await db.prepare('UPDATE sitecheck_sites SET last_weekly_at = ? WHERE id = ?').bind(new Date().toISOString(), siteId).run();
    },

    async weeklySites(limit = 100) {
      const rows = await db.prepare(
        `SELECT * FROM sitecheck_sites WHERE active = 1 AND verified = 1
         AND (last_weekly_at IS NULL OR last_weekly_at < datetime('now', '-6 days')) LIMIT ?`,
      ).bind(limit).all();
      return rows.results || [];
    },

    async recentChecks(siteId, limit = 7) {
      const rows = await db.prepare(
        'SELECT * FROM sitecheck_checks WHERE site_id = ? ORDER BY id DESC LIMIT ?',
      ).bind(siteId, limit).all();
      return rows.results || [];
    },

    /* ---------------- inbound emails (short redacted rows only) ---------------- */
    async insertEmail(row) {
      const res = await db.prepare(
        `INSERT OR IGNORE INTO agent_emails
         (id, from_addr, from_name, to_addr, subject, snippet, category, lang, draft, status, message_id, created_at, telegram_notified)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
      ).bind(
        row.id, row.fromAddr || '', row.fromName || '', row.toAddr || '', row.subject || '',
        row.snippet || '', row.category || 'other', row.lang || 'en', row.draft || '',
        row.status || 'new', row.messageId || '', row.createdAt,
      ).run();
      return (res && res.meta && res.meta.changes > 0) ? 'inserted' : 'duplicate';
    },

    async getEmail(id) {
      return db.prepare('SELECT * FROM agent_emails WHERE id = ?').bind(id).first();
    },

    async updateEmail(id, patch) {
      const allowed = ['status', 'draft', 'detail', 'decided_at', 'sent_at', 'telegram_notified'];
      const sets = [];
      const args = [];
      for (const key of allowed) {
        if (Object.prototype.hasOwnProperty.call(patch, key)) {
          sets.push(`${key} = ?`);
          args.push(patch[key]);
        }
      }
      if (!sets.length) return;
      args.push(id);
      await db.prepare(`UPDATE agent_emails SET ${sets.join(', ')} WHERE id = ?`).bind(...args).run();
    },

    async listEmails(status, limit = 20) {
      const rows = status
        ? await db.prepare('SELECT * FROM agent_emails WHERE status = ? ORDER BY created_at DESC LIMIT ?').bind(status, limit).all()
        : await db.prepare('SELECT * FROM agent_emails ORDER BY created_at DESC LIMIT ?').bind(limit).all();
      return rows.results || [];
    },

    async lastEmailAt() {
      const r = await db.prepare('SELECT created_at FROM agent_emails ORDER BY created_at DESC LIMIT 1').first();
      return (r && r.created_at) || '';
    },

    /* ---------------- connector health ---------------- */
    async getHealth(service) {
      return db.prepare('SELECT * FROM agent_health WHERE service = ?').bind(service).first();
    },

    async upsertHealth(h) {
      await db.prepare(
        `INSERT INTO agent_health (service, status, detail, next_step, checked_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(service) DO UPDATE SET status = excluded.status, detail = excluded.detail,
           next_step = excluded.next_step, checked_at = excluded.checked_at`,
      ).bind(h.service, h.status, String(h.detail || '').slice(0, 200), String(h.nextStep || '').slice(0, 200), h.at).run();
    },

    async listHealth() {
      const rows = await db.prepare('SELECT * FROM agent_health ORDER BY service ASC').all();
      return rows.results || [];
    },

    async stats() {
      const [leads, needsOwner, queued, posted, sites, checks, emails, emailsDrafted] = await Promise.all([
        db.prepare('SELECT COUNT(*) AS n FROM agent_leads').first(),
        db.prepare("SELECT COUNT(*) AS n FROM agent_replies WHERE status = 'needs_owner'").first(),
        db.prepare("SELECT COUNT(*) AS n FROM agent_replies WHERE status = 'queued'").first(),
        db.prepare("SELECT COUNT(*) AS n FROM agent_replies WHERE status = 'posted'").first(),
        db.prepare('SELECT COUNT(*) AS n FROM sitecheck_sites WHERE active = 1 AND verified = 1').first(),
        db.prepare('SELECT COUNT(*) AS n FROM sitecheck_checks').first(),
        db.prepare('SELECT COUNT(*) AS n FROM agent_emails').first(),
        db.prepare("SELECT COUNT(*) AS n FROM agent_emails WHERE status = 'drafted'").first(),
      ]);
      return {
        leads: (leads && Number(leads.n)) || 0,
        needsOwner: (needsOwner && Number(needsOwner.n)) || 0,
        queued: (queued && Number(queued.n)) || 0,
        posted: (posted && Number(posted.n)) || 0,
        sites: (sites && Number(sites.n)) || 0,
        checks: (checks && Number(checks.n)) || 0,
        emails: (emails && Number(emails.n)) || 0,
        emailsDrafted: (emailsDrafted && Number(emailsDrafted.n)) || 0,
      };
    },
  };
}
