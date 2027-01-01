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

export function repositoryNames(repositories: Iterable<string>) {
  const names = new Map([...repositories].map(repository => [repository, repository.slice(repository.lastIndexOf('/') + 1)]));
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const name of names.values()) {
    if (seen.has(name)) repeated.add(name);
    seen.add(name);
  }
  for (const [repository, name] of names) {
    if (repeated.has(name)) names.set(repository, repository);
  }
  return names;
}

export function productsByWorkspace(products: Product[]) {
  const byWorkspace = new Map<string, Product>();
  for (const product of products) {
    for (const ws of product.workspaces) byWorkspace.set(ws.serverId + '/' + ws.workspaceId, product);
  }
  return byWorkspace;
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
    const name = repository ?? (repositoryUnread ? space.project ?? space.workspace : unassignedProduct.name);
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
  const assigned = [...products.values()];
  const names = repositoryNames(assigned.flatMap(product => product.repository ?? []));
  for (const product of assigned) {
    if (product.repository) product.name = names.get(product.repository) ?? product.repository;
  }
  const sorted = assigned.sort((a, b) => a.name.localeCompare(b.name, 'zh-TW'));
  return unassigned ? [...sorted, unassigned] : sorted;
}
