import { z } from 'zod';

export const menuIds = [
  'workspace',
  'classes',
  'attendance',
  'random-roll-call',
  'accounts',
  'roles',
  'authorization',
] as const;
export type MenuId = (typeof menuIds)[number];
export type Permission =
  | 'classes.read'
  | 'classes.manage'
  | 'attendance.read'
  | 'attendance.manage'
  | 'random-roll-call.use'
  | 'accounts.read'
  | 'accounts.manage'
  | 'roles.read'
  | 'roles.manage'
  | 'roles.grant';

export interface MenuDefinition {
  id: MenuId;
  label: string;
  path: string;
  description: string;
  group: '工作空间' | '系统管理';
  permissions: Permission[];
}

// 首版采用菜单级授权：授予菜单，同时授予该功能明确列出的接口权限。
// 浏览器只负责展示，服务端仍在每次请求中校验独立的稳定权限码。
export const MENU_DEFINITIONS: MenuDefinition[] = [
  {
    id: 'workspace',
    label: '我的工作台',
    path: '/',
    description: '教师工具入口与个人账户概览',
    group: '工作空间',
    permissions: [],
  },
  {
    id: 'classes',
    label: '班级管理',
    path: '/classes',
    description: '管理自己的班级与学生名册',
    group: '工作空间',
    permissions: ['classes.read', 'classes.manage'],
  },
  {
    id: 'attendance',
    label: '出勤点名',
    path: '/attendance',
    description: '按班级点名、补充缺勤原因和查看历史记录',
    group: '工作空间',
    permissions: ['attendance.read', 'attendance.manage'],
  },
  {
    id: 'random-roll-call',
    label: '随机点名',
    path: '/random-roll-call',
    description: '按班级随机抽取学生，保留本机进度并切换互动主题',
    group: '工作空间',
    permissions: ['random-roll-call.use'],
  },
  {
    id: 'accounts',
    label: '账户管理',
    path: '/accounts',
    description: '创建、编辑、停用账户，分配角色与重置密码',
    group: '系统管理',
    permissions: ['accounts.read', 'accounts.manage'],
  },
  {
    id: 'roles',
    label: '角色管理',
    path: '/roles',
    description: '维护角色名称、说明与角色列表',
    group: '系统管理',
    permissions: ['roles.read', 'roles.manage'],
  },
  {
    id: 'authorization',
    label: '菜单授权',
    path: '/authorization',
    description: '为角色配置可访问菜单及其对应功能权限',
    group: '系统管理',
    permissions: ['roles.read', 'roles.grant'],
  },
];

export const passwordSchema = z.string().min(12, '密码至少 12 位').max(128, '密码最多 128 位');
export const usernameSchema = z
  .string()
  .trim()
  .min(3)
  .max(40)
  .regex(/^[a-zA-Z0-9_.-]+$/, '登录名仅支持字母、数字、点、下划线和短横线')
  .transform((value) => value.toLowerCase());
export const loginSchema = z.object({
  username: usernameSchema,
  password: z.string().min(1).max(128),
});
const listSearchSchema = z
  .string()
  .trim()
  .max(200, '搜索内容最多 200 字')
  .refine((value) => !value.includes('\0'), '搜索内容包含无效字符')
  .optional();
export const listRolesQuerySchema = z.strictObject({ search: listSearchSchema });
export const listAccountsQuerySchema = listRolesQuerySchema.extend({
  status: z.enum(['active', 'disabled']).optional(),
});
const classTextSchema = z
  .string()
  .trim()
  .refine((value) => !value.includes('\0'), '包含无效字符');
export const classSchema = z.strictObject({
  name: classTextSchema.pipe(z.string().min(1, '请输入班级名称').max(60, '班级名称最多 60 字')),
});
export const studentSchema = z.strictObject({
  name: classTextSchema.pipe(z.string().min(1, '请输入学生姓名').max(60, '姓名最多 60 字')),
  studentNumber: classTextSchema.pipe(z.string().max(40, '学号最多 40 字')).default(''),
  notes: classTextSchema.pipe(z.string().max(500, '备注最多 500 字')).default(''),
});
export const MAX_STUDENT_IMPORT_ROWS = 1000;
export const importStudentsSchema = z.strictObject({
  students: z
    .array(studentSchema)
    .min(1, '请至少导入一名学生')
    .max(MAX_STUDENT_IMPORT_ROWS, '每次最多导入 1000 名学生'),
});
export const listClassesQuerySchema = z.strictObject({ search: listSearchSchema });
export const listStudentsQuerySchema = z.strictObject({ search: listSearchSchema });
export const startAttendanceSchema = z.strictObject({
  classId: z.string().uuid(),
  requestId: z.string().uuid(),
});
export const listAttendanceQuerySchema = z.strictObject({
  classId: z.string().uuid().optional(),
  status: z.enum(['in_progress', 'completed']).optional(),
});
export const updateAttendanceEntrySchema = z
  .strictObject({
    status: z.enum(['present', 'absent']).optional(),
    absenceReason: classTextSchema.pipe(z.string().max(500, '缺勤原因最多 500 字')).optional(),
  })
  .refine(
    (value) => value.status !== undefined || value.absenceReason !== undefined,
    '请填写点名结果或缺勤原因',
  );
export const createAccountSchema = z.object({
  username: usernameSchema,
  displayName: z.string().trim().min(1).max(60),
  password: passwordSchema,
  roleIds: z.array(z.string().uuid()).max(30),
});
export const updateAccountSchema = z.object({
  displayName: z.string().trim().min(1).max(60),
  status: z.enum(['active', 'disabled']),
  roleIds: z.array(z.string().uuid()).max(30),
});
export const createRoleSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[a-z][a-z0-9_-]*$/),
  name: z.string().trim().min(1).max(40),
  description: z.string().trim().max(200).default(''),
});
export const updateRoleSchema = createRoleSchema.omit({ code: true });
export const grantMenusSchema = z.object({ menuIds: z.array(z.enum(menuIds)).max(menuIds.length) });
export const resetPasswordSchema = z.object({ password: passwordSchema });
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});

export type CreateAccountInput = z.infer<typeof createAccountSchema>;
export type ListAccountsQuery = z.infer<typeof listAccountsQuerySchema>;
export type ListRolesQuery = z.infer<typeof listRolesQuerySchema>;
export type UpdateAccountInput = z.infer<typeof updateAccountSchema>;
export type CreateRoleInput = z.infer<typeof createRoleSchema>;
export type UpdateRoleInput = z.infer<typeof updateRoleSchema>;
export type ClassInput = z.infer<typeof classSchema>;
export type StudentInput = z.infer<typeof studentSchema>;
export type ImportStudentsInput = z.infer<typeof importStudentsSchema>;
export interface ImportStudentsResult {
  importedCount: number;
}
export type ListClassesQuery = z.infer<typeof listClassesQuerySchema>;
export type ListStudentsQuery = z.infer<typeof listStudentsQuerySchema>;
export type StartAttendanceInput = z.infer<typeof startAttendanceSchema>;
export type ListAttendanceQuery = z.infer<typeof listAttendanceQuerySchema>;
export type UpdateAttendanceEntryInput = z.infer<typeof updateAttendanceEntrySchema>;

export type AttendanceStatus = 'pending' | 'present' | 'absent';
export interface AttendanceEntry {
  id: string;
  studentId: string | null;
  studentNumber: string;
  name: string;
  status: AttendanceStatus;
  absenceReason: string;
}
export interface AttendanceRecord {
  id: string;
  classId: string | null;
  className: string;
  startedAt: string;
  completedAt: string | null;
  totalCount: number;
  presentCount: number;
  absentCount: number;
  pendingCount: number;
}
export interface AttendanceDetail extends AttendanceRecord {
  entries: AttendanceEntry[];
}

export interface Classroom {
  id: string;
  name: string;
  studentCount: number;
  createdAt: string;
}
export interface Student {
  id: string;
  classId: string;
  studentNumber: string;
  name: string;
  notes: string;
  createdAt: string;
}
export interface RandomRollCallStudent {
  id: string;
  name: string;
  studentNumber: string;
}

export interface Role {
  id: string;
  code: string;
  name: string;
  description: string;
  builtIn: boolean;
  menuIds: MenuId[];
  accountCount: number;
}
export interface Account {
  id: string;
  username: string;
  displayName: string;
  status: 'active' | 'disabled';
  roleIds: string[];
  roleNames: string[];
  createdAt: string;
}
export interface SessionUser {
  id: string;
  username: string;
  displayName: string;
  roles: { id: string; code: string; name: string }[];
  menuIds: MenuId[];
  permissions: Permission[];
  isAdmin: boolean;
}
export interface ApiError {
  message: string;
  code: string;
}
export interface Success {
  ok: true;
}
