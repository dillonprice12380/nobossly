// Deletes messages sent through a lead link that nobody confirmed. The member
// never sees them, so nobody else could clear them out.

const KEEP_DAYS = 7;   // the confirmation email and the privacy policy say so too

async function run(sc, { now = new Date() } = {}) {
  const cutoff = new Date(now.getTime() - KEEP_DAYS * 86400000).toISOString();
  const { data, error } = await sc.from('leads').delete().eq('source', 'form').is('confirmed_at', null).lt('created_at', cutoff).select('id');
  if (error) throw new Error(error.message || String(error));
  return { deleted: (data || []).length };
}

module.exports = { run, KEEP_DAYS };
