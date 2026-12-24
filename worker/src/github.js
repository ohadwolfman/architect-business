// שמירת קבצים בגיטהאב דרך Git Data API

async function gh(env, path, init = {}) {
  const r = await fetch(`https://api.github.com/repos/${env.REPO}${path}`, {
    ...init,
    headers: {
      'Authorization': `Bearer ${env.GITHUB_TOKEN}`,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'shulidw-editor',
      ...(init.body ? { 'Content-Type': 'application/json' } : {})
    }
  });
  if (!r.ok) throw Object.assign(new Error('github'), { status: r.status, body: (await r.text()).slice(0, 500) });
  return r.json();
}

// כל הקבצים נכנסים ב-commit אחד (blobs → tree → commit → עדכון הענף).
// אם מישהו אחר דחף לענף באמצע, מנסים שוב פעם אחת על בסיס הגרסה החדשה.
export async function commitFiles(env, files, message) {
  const blobs = [];
  for (const f of files) blobs.push(await gh(env, '/git/blobs', { method: 'POST', body: JSON.stringify({ content: f.base64, encoding: 'base64' }) }));
  for (let attempt = 0; ; attempt++) {
    const ref = await gh(env, `/git/ref/heads/${env.BRANCH}`);
    const head = ref.object.sha;
    const headCommit = await gh(env, `/git/commits/${head}`);
    const tree = await gh(env, '/git/trees', {
      method: 'POST',
      body: JSON.stringify({ base_tree: headCommit.tree.sha, tree: files.map((f, i) => ({ path: f.path, mode: '100644', type: 'blob', sha: blobs[i].sha })) })
    });
    const commit = await gh(env, '/git/commits', { method: 'POST', body: JSON.stringify({ message, tree: tree.sha, parents: [head] }) });
    try {
      await gh(env, `/git/refs/heads/${env.BRANCH}`, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha, force: false }) });
      return commit.sha;
    } catch (e) {
      if (e.status === 422 && attempt === 0) continue;
      throw e;
    }
  }
}
