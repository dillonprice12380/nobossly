// Whose rows an engine call reads and writes (docs/workspace-builder-plan.md).
//
// `owner` is either a member id, as before workspaces, or
// { userId, workspaceId } for one workspace's rows. A bare id still works: it
// reads all of the member's rows, and the database files a new row under the
// member's current workspace (migrations/2026-11-30_workspaces.sql). Every
// query names the member on top of the row policies, whichever form is used.

const isObj = o => !!o && typeof o === 'object';
const idOf = o => (isObj(o) ? o.userId : o);
const wsOf = o => (isObj(o) && o.workspaceId ? o.workspaceId : null);

// Narrow a query to the owner's rows.
function scope(q, o) {
  const w = wsOf(o);
  q = q.eq('user_id', idOf(o));
  return w ? q.eq('workspace_id', w) : q;
}

// The columns a new row needs: the member, and the workspace when known.
const stamp = o => (wsOf(o) ? { user_id: idOf(o), workspace_id: wsOf(o) } : { user_id: idOf(o) });

module.exports = { idOf, wsOf, scope, stamp };
