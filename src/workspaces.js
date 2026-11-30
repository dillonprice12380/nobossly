// Workspaces (docs/workspace-builder-plan.md, PR 1a).
//
// A member's boards, number logs, checklists, worksheets and surveys belong
// to a workspace. For now every member has exactly one (made from their path
// by migrations/2026-11-30_workspaces.sql), so pages look the same as
// before; what changes is that every read and write names the workspace.
//
// `attach` puts the member's current workspace on the request:
//   req.workspace  the row, or null
//   req.owner      { userId, workspaceId } for the engines (src/engines/owner),
//                  or the bare member id if the migration has not run yet,
//                  which is exactly the old behavior.

const { missing } = require('./engines/errors');

// The template each path starts as, and its finish line. The SQL function
// public.workspace_template_of() holds the same table; test/workspaces.js
// checks they agree. A subpath entry wins over the path's default.
const FROM_PATH = [
  { path: 'creator',          template: 'creator',          finish: 'floor', name: 'Content Creator' },
  { path: 'freelancer',       template: 'freelance',        finish: 'floor', name: 'Freelance Service' },
  { path: 'consultant',       template: 'coach_consultant', finish: 'floor', name: 'Coach or Consultant' },
  { path: 'local_service',    template: 'local_service',    finish: 'floor', name: 'Local Service' },
  { path: 'brick_mortar',     template: 'brick_mortar',     finish: 'fit',   name: 'Brick & Mortar' },
  { path: 'online_store', sub: 'digital', template: 'digital_products', finish: 'floor', name: 'Digital Products & Courses' },
  { path: 'online_store',     template: 'ecommerce',        finish: 'fit',   name: 'E-commerce' },
  { path: 'physical_product', template: 'physical_product', finish: 'fit',   name: 'Physical Product' },
  { path: 'software',         template: 'startup',          finish: 'fit',   name: 'Startup / Software' }
];
const BLANK = { template: 'blank', finish: null, name: 'Untitled workspace' };

function templateOf(path, subpath) {
  return FROM_PATH.find(t => t.path === path && t.sub && t.sub === subpath)
    || FROM_PATH.find(t => t.path === path && !t.sub)
    || BLANK;
}

const COLS = 'id, owner_id, template_key, subpath, name, finish_line, settings, revenue_goal, archived_at, opened_at, created_at, updated_at';

// The member's current workspace: the most recently opened one that is not
// archived, made from their path if they have none. null if the table is not
// there yet.
async function current(sb, userId) {
  const read = () => sb.from('workspaces').select(COLS).eq('owner_id', userId).is('archived_at', null)
    .order('opened_at', { ascending: false }).limit(1).maybeSingle();
  let { data, error } = await read();
  if (error) {
    if (!missing(error)) console.error('[workspaces] read failed:', error.message);
    return null;
  }
  if (data) return data;
  const made = await sb.rpc('my_workspace');
  if (made.error) { console.error('[workspaces] my_workspace failed:', made.error.message); return null; }
  ({ data } = await read());
  return data || null;
}

const ownerFor = (userId, ws) => (ws ? { userId, workspaceId: ws.id } : userId);

// Middleware for signed-in pages that show or change workspace rows.
async function attach(req, res, next) {
  try {
    req.workspace = req.user ? await current(req.sb, req.user.id) : null;
  } catch (e) {
    console.error('[workspaces] attach failed:', e.message || e);
    req.workspace = null;
  }
  req.owner = req.user ? ownerFor(req.user.id, req.workspace) : null;
  res.locals.workspace = req.workspace;
  next();
}

// The columns a new workspace row of any table needs (workspace_docs,
// surveys...). Without a workspace the database fills it in.
const inWorkspace = req => (req.workspace ? { workspace_id: req.workspace.id } : {});

/**
 * Keep the current workspace in step when a member picks or switches path
 * (choose-path still writes profiles.path, subpath and path_answers). Only
 * while a workspace is still what its path made it: a workspace a member has
 * renamed keeps its name.
 */
function pathPatch(ws, { path, subpath, answers }) {
  const t = templateOf(path, subpath);
  const wasDefault = !ws || [BLANK.name].concat(FROM_PATH.map(x => x.name)).includes(ws.name);
  const settings = Object.assign({}, (ws && ws.settings) || {});
  if (answers !== undefined) settings.answers = answers && typeof answers === 'object' ? answers : {};
  const patch = {
    template_key: t.template,
    finish_line: t.finish,
    subpath: t.template !== 'blank' && /^[a-z][a-z0-9_]{1,39}$/.test(subpath || '') ? subpath : null,
    settings
  };
  if (wasDefault) patch.name = t.name;
  return patch;
}

async function followPath(sb, userId, change) {
  const ws = await current(sb, userId);
  if (!ws) return null;
  const { error } = await sb.from('workspaces').update(pathPatch(ws, change)).eq('id', ws.id).eq('owner_id', userId);
  if (error) console.error('[workspaces] follow path failed:', error.message);
  return ws.id;
}

module.exports = { FROM_PATH, BLANK, templateOf, current, ownerFor, attach, inWorkspace, pathPatch, followPath, COLS };
