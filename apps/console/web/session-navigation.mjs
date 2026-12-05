import { evaluateConsoleRouteAccess } from "../../../packages/access-center/lib/access-center-utils.mjs";

export const hasSessionCapability = (context, capability) => Boolean(context?.authenticated && context.capabilities?.some(value => value === "*" || value === capability));
export const permitsProject = (context, projectId) => Boolean(context?.authenticated && projectId && context.project_allowlist?.some(value => value === "*" || value === projectId));
export const permittedProjects = (context, projects) => projects.filter(project => permitsProject(context, typeof project === "string" ? project : project.project_id));

export function sessionLanding(context, mediaProjects = [], { passwordChanged = false } = {}) {
  if (!context?.authenticated) return "/login";
  if (context.user?.must_change_password && !passwordChanged) return "/account";
  const project = permittedProjects(context, mediaProjects)[0];
  if (project && hasSessionCapability(context, "video.read") && !hasSessionCapability(context, "autopilot.plan")) return `/media?project=${encodeURIComponent(project)}`;
  if (hasSessionCapability(context, "autopilot.plan")) {
    const firstProject = context.project_allowlist?.find(value => value !== "*");
    return firstProject ? `/?project=${encodeURIComponent(firstProject)}` : "/";
  }
  return "/account";
}

export function canReadAgentRecord(context, record) {
  if (!hasSessionCapability(context, "autopilot.plan") || !record) return false;
  const plan = record.plan ?? record;
  const project = plan.target_project ?? record.projectId ?? record.project_id;
  // Legacy records without project/author metadata are visible only to platform administrators.
  if (context.capabilities.includes("*") && context.project_allowlist?.includes("*")) return true;
  return permitsProject(context, project) && (plan.requested_by?.user_id ?? record.userId) === context.user?.user_id;
}

export function pageAccess(context, routeId, projectId) {
  return (!projectId || permitsProject(context, projectId))
    && evaluateConsoleRouteAccess(routeId, context).allowed
    && (!["dashboard", "cockpit"].includes(routeId) || hasSessionCapability(context, "autopilot.plan"));
}
