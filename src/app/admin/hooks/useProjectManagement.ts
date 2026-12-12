import { useEffect, useState, useCallback } from 'react';
import {
  fetchProjectsService,
  createProjectService,
  updateProjectService,
  deleteProjectService,
  ProjectInUseError,
} from '../services/projectService';
import type {
  Project,
  ProjectDepartment,
  ProjectStatus,
  DeleteProjectOutcome,
} from '../services/projectService';

export type { DeleteProjectOutcome };

export function useProjectManagement() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [messageType, setMessageType] = useState<'success' | 'error'>('success');

  const loadProjects = useCallback(async () => {
    setLoading(true);
    setMessage('');
    try {
      const list = await fetchProjectsService();
      setProjects(list);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to load projects');
      setMessageType('error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  const addProject = async (
    projectName: string,
    department: ProjectDepartment,
    projectStatus: ProjectStatus = 'active'
  ) => {
    setMessage('');
    try {
      await createProjectService(projectName, department, projectStatus);
      setMessage('Project added successfully');
      setMessageType('success');
      await loadProjects();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to add project');
      setMessageType('error');
    }
  };

  const updateProject = async (
    projectId: string,
    updates: {
      project_name?: string;
      department?: ProjectDepartment;
      project_status?: ProjectStatus;
    }
  ): Promise<boolean> => {
    setMessage('');
    try {
      const result = await updateProjectService(projectId, updates);
      setMessage(
        result.renamed
          ? 'Project renamed and saved to the database'
          : 'Project updated successfully'
      );
      setMessageType('success');
      await loadProjects();
      return true;
    } catch (err) {
      setMessage(
        err instanceof Error ? err.message : 'Failed to update project'
      );
      setMessageType('error');
      return false;
    }
  };

  const deleteProject = async (
    projectId: string
  ): Promise<DeleteProjectOutcome> => {
    setMessage('');
    try {
      await deleteProjectService(projectId);
      setMessage('Project deleted successfully');
      setMessageType('success');
      await loadProjects();
      return { ok: true };
    } catch (err) {
      const projectInUse = err instanceof ProjectInUseError;
      setMessage(
        err instanceof Error ? err.message : 'Failed to delete project'
      );
      setMessageType('error');
      return {
        ok: false,
        projectInUse,
        attendanceCount: projectInUse ? err.attendanceCount : 0,
      };
    }
  };

  return {
    projects,
    loading,
    message,
    messageType,
    loadProjects,
    addProject,
    updateProject,
    deleteProject,
    setMessage,
  };
}
