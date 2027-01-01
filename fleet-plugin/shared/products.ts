import type { Project, Workspace } from './inventory.ts';

export type Product = {
  id: string;
  name: string;
  repository: string | null;
  repositoryUnread: boolean;
  workspaces: Workspace[];
  emptyProjects: Project[];
};

export const unassignedProduct = { id: 'unassigned', name: '沒歸到產品' };

export function repositoryName(repository: string) {
  return repository.slice(repository.lastIndexOf('/') + 1);
}

export function groupProducts(workspaces: Workspace[], projects: Project[]) {
  const byProject = new Map<string, string | null>();
  const occupied = new Set<string>();
  for (const space of workspaces) {
    if (!space.projectId) continue;
    const id = space.serverId + '/' + space.projectId;
    occupied.add(id);
    if (space.repository) {
      const previous = byProject.get(id);
      byProject.set(id, previous === undefined || previous === space.repository ? space.repository : null);
    }
  }

  const products = new Map<string, Product>();
  for (const space of workspaces) {
    const project = space.projectId ? space.serverId + '/' + space.projectId : null;
    const inherited = space.repositoryUnread && project ? byProject.get(project) : null;
    const repository = space.repository ?? inherited ?? null;
    const repositoryUnread = !repository && space.repositoryUnread;
    const id = repository ? 'repo:' + repository : repositoryUnread
      ? 'unread:' + (project ?? space.serverId + '/' + space.workspaceId) : unassignedProduct.id;
    const name = repository ? repositoryName(repository) :
      repositoryUnread ? space.project ?? space.workspace : unassignedProduct.name;
    const product = products.get(id) ?? { id, name, repository, repositoryUnread, workspaces: [], emptyProjects: [] };
    product.workspaces.push(space);
    products.set(id, product);
  }
  for (const project of projects) {
    const key = project.serverId + '/' + project.projectId;
    if (occupied.has(key)) continue;
    const id = project.git ? 'unread:' + key : unassignedProduct.id;
    const product = products.get(id) ?? {
      id, name: project.git ? project.name : unassignedProduct.name,
      repository: null, repositoryUnread: project.git, workspaces: [], emptyProjects: [],
    };
    if (!project.git) product.emptyProjects.push(project);
    products.set(id, product);
  }
  const unassigned = products.get(unassignedProduct.id);
  products.delete(unassignedProduct.id);
  const sorted = [...products.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh-TW'));
  return unassigned ? [...sorted, unassigned] : sorted;
}
