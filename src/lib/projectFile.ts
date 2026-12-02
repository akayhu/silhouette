import { api } from './api';
import { addCustomFont, readFontFiles } from './customFonts';
import { deleteLocalFiles, readLocalFile, saveLocalFile } from './localMedia';
import { projectDrafts } from './projectDrafts';
import { lutIdsIn, readLutFile, restoreLut } from './luts';
import { pack, projectFileName, unpack, type PackedFile, type PackedLut } from './projectFileCore';

/** 打包一個專案。missing 是這台裝置上找不到、沒能放進去的素材名稱 */
export async function exportProjectFile(userId: string, projectId: string): Promise<{ blob: Blob; fileName: string; missing: string[] }> {
  const { project } = await api.project(projectId);
  // 還沒同步到帳戶的修改也要帶走
  const draft = (await projectDrafts.list(userId, projectId).catch(() => [])).find((d) => d.savedAt > Date.parse(project.updatedAt));
  const source = draft?.data ?? project.data;
  const name = draft?.name ?? project.name;

  const files: PackedFile[] = [];
  const blobs: Blob[] = [];
  const missing: string[] = [];
  const media = [];
  for (const m of source.media) {
    if (!m.local && !m.url.startsWith('/uploads/')) {
      media.push(m);
      continue;
    }
    let found: { blob: Blob; name: string } | null = null;
    if (m.local) {
      const stored = await readLocalFile(m.id);
      if (stored) found = { blob: stored.blob, name: stored.name };
    } else {
      // 改版前上傳到伺服器的舊素材：下載後一起打包
      const res = await fetch(m.url);
      if (res.ok) found = { blob: await res.blob(), name: m.name };
    }
    if (found) {
      files.push({ id: m.id, name: found.name, type: found.blob.type, size: found.blob.size });
      blobs.push(found.blob);
      media.push({ ...m, url: `local:${m.id}`, local: m.local ?? { fileName: found.name, size: found.blob.size, type: found.blob.type } });
    } else {
      // 分離出的人聲不在也沒關係（會改用原聲），不用警告
      if (m.origin !== 'stem') missing.push(m.name);
      media.push(m.local ? { ...m, url: `local:${m.id}` } : m);
    }
  }
  const data = { ...source, media };
  const fonts = await readFontFiles(JSON.stringify(data));
  // 用到的調色檔（這台電腦上找得到的）一起帶走
  const lutFiles: { info: PackedLut; blob: Blob }[] = [];
  for (const id of new Set(lutIdsIn(data))) {
    const found = await readLutFile(id);
    if (found) lutFiles.push({ info: { id, name: found.name, size: found.lut.size }, blob: new Blob([found.lut.data as BlobPart]) });
  }
  const blob = pack(
    { version: 1, name, thumbnail: project.thumbnail ?? null, data, files, fonts: fonts.map((f) => ({ family: f.family, label: f.label, size: f.blob.size })), luts: lutFiles.map((l) => l.info) },
    [...blobs, ...fonts.map((f) => f.blob), ...lutFiles.map((l) => l.blob)],
  );
  return { blob, fileName: projectFileName(name), missing };
}

/** 讀專案檔，建立一個新專案。素材存到這台裝置；已經有的素材不會被覆蓋 */
export async function importProjectFile(file: Blob): Promise<{ id: string; fontProblems: number }> {
  const { manifest, files, fonts, luts } = await unpack(file);
  const added: string[] = [];
  try {
    for (const [i, f] of manifest.files.entries()) {
      if (await readLocalFile(f.id)) continue;
      added.push(f.id);
      await saveLocalFile(f.id, files[i], f.name);
    }
    const { project } = await api.createProject({ name: manifest.name, aspect: manifest.data.aspect });
    await api.updateProject(project.id, { data: manifest.data, thumbnail: manifest.thumbnail ?? undefined, expectedUpdatedAt: project.updatedAt });
    for (const [i, l] of manifest.luts.entries()) await restoreLut(l.id, l.name, { size: l.size, data: new Uint8Array(await luts[i].arrayBuffer()) }).catch(() => {});
    let fontProblems = 0;
    for (const [i, f] of manifest.fonts.entries()) {
      try {
        // 字型代號由檔名決定，用原本的名稱還原
        await addCustomFont(new File([fonts[i]], `${f.label}.ttf`));
      } catch {
        fontProblems++;
      }
    }
    return { id: project.id, fontProblems };
  } catch (error) {
    // 沒建成專案（例如本月額度用完、空間不夠），剛存的素材要收掉
    await deleteLocalFiles(added);
    throw error;
  }
}
