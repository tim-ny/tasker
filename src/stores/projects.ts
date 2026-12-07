import { defineStore } from "pinia";
import { api } from "@/lib/api";
import type { ProjectCreateInput, ProjectDto, SpaceDto, StatusDto } from "../../shared/schemas/tasks";

/** Spaces, projects and the workflow statuses (loaded once, cached). */
export const useProjectsStore = defineStore("projects", {
  state: () => ({
    spaces: [] as SpaceDto[],
    projects: [] as ProjectDto[],
    statuses: [] as StatusDto[],
    loaded: false,
    loading: false,
  }),

  getters: {
    projectById: (state) => (id: string | null | undefined) =>
      id ? (state.projects.find((p) => p.id === id) ?? null) : null,
  },

  actions: {
    async load(force = false) {
      if (this.loaded && !force) return;
      this.loading = true;
      try {
        const [spaces, projects, statuses] = await Promise.all([
          api.get<{ spaces: SpaceDto[] }>("/api/spaces"),
          api.get<{ projects: ProjectDto[] }>("/api/projects"),
          api.get<{ statuses: StatusDto[] }>("/api/statuses"),
        ]);
        this.spaces = spaces.spaces;
        this.projects = projects.projects;
        this.statuses = statuses.statuses;
        this.loaded = true;
      } finally {
        this.loading = false;
      }
    },

    async createProject(input: ProjectCreateInput): Promise<ProjectDto> {
      const { project } = await api.post<{ project: ProjectDto }>("/api/projects", input);
      this.projects = [...this.projects, project];
      return project;
    },

    async createSpace(name: string): Promise<SpaceDto> {
      const { space } = await api.post<{ space: SpaceDto }>("/api/spaces", { name });
      this.spaces = [...this.spaces, space];
      return space;
    },
  },
});
