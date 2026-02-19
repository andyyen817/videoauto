/**
 * 小红书爬虫任务管理器
 * 负责任务生命周期管理、状态持久化、进度事件管理
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// 任务状态文件路径
const TASK_STATE_FILE = path.join(__dirname, '..', 'data', 'materials', 'xhs', 'tasks.json');

// 任务状态枚举
const TaskStatus = {
    PENDING: 'pending',
    RUNNING: 'running',
    PAUSED: 'paused',
    COMPLETED: 'completed',
    FAILED: 'failed',
    CANCELLED: 'cancelled'
};

/**
 * 任务管理器类
 */
class XHSTaskManager {
    constructor() {
        this.tasks = new Map();
        this.progressListeners = new Map();
        this.loadTasks();
    }

    /**
     * 从文件加载任务状态
     */
    loadTasks() {
        try {
            if (fs.existsSync(TASK_STATE_FILE)) {
                const data = fs.readFileSync(TASK_STATE_FILE, 'utf-8');
                const tasksArray = JSON.parse(data);
                tasksArray.forEach(task => {
                    // 将运行中的任务重置为失败状态
                    if (task.status === TaskStatus.RUNNING) {
                        task.status = TaskStatus.FAILED;
                        task.error = '服务器重启，任务中断';
                    }
                    this.tasks.set(task.id, task);
                });
                console.log(`[XHSTaskManager] 加载了 ${this.tasks.size} 个任务`);
            }
        } catch (error) {
            console.error('[XHSTaskManager] 加载任务状态失败:', error.message);
        }
    }

    /**
     * 保存任务状态到文件
     */
    saveTasks() {
        try {
            const tasksArray = Array.from(this.tasks.values());
            const dir = path.dirname(TASK_STATE_FILE);
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
            fs.writeFileSync(TASK_STATE_FILE, JSON.stringify(tasksArray, null, 2));
        } catch (error) {
            console.error('[XHSTaskManager] 保存任务状态失败:', error.message);
        }
    }

    /**
     * 生成唯一任务ID
     */
    generateTaskId() {
        return `xhs_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    }

    /**
     * 创建新任务
     */
    createTask(config) {
        const taskId = this.generateTaskId();
        const task = {
            id: taskId,
            status: TaskStatus.PENDING,
            config: {
                keyword: config.keyword || '',
                maxNotes: config.maxNotes || 20,
                maxComments: config.maxComments || 50,
                enableMedia: config.enableMedia !== false,
                enableComments: config.enableComments !== false
            },
            progress: {
                total: 0,
                current: 0,
                percent: 0,
                message: '任务已创建，等待开始'
            },
            results: {
                notes: [],
                totalCollected: 0,
                mediaFiles: []
            },
            error: null,
            createdAt: new Date().toISOString(),
            startedAt: null,
            completedAt: null
        };

        this.tasks.set(taskId, task);
        this.saveTasks();
        this.notifyProgress(taskId, task);

        return taskId;
    }

    /**
     * 获取任务
     */
    getTask(taskId) {
        return this.tasks.get(taskId);
    }

    /**
     * 获取所有任务
     */
    getAllTasks() {
        return Array.from(this.tasks.values()).sort((a, b) => {
            return new Date(b.createdAt) - new Date(a.createdAt);
        });
    }

    /**
     * 更新任务状态
     */
    updateTaskStatus(taskId, status, error = null) {
        const task = this.tasks.get(taskId);
        if (!task) return;

        task.status = status;
        task.error = error;

        if (status === TaskStatus.RUNNING && !task.startedAt) {
            task.startedAt = new Date().toISOString();
        }

        if (status === TaskStatus.COMPLETED || status === TaskStatus.FAILED || status === TaskStatus.CANCELLED) {
            task.completedAt = new Date().toISOString();
        }

        this.saveTasks();
        this.notifyProgress(taskId, task);
    }

    /**
     * 更新任务进度
     */
    updateProgress(taskId, current, total, message) {
        const task = this.tasks.get(taskId);
        if (!task) return;

        task.progress.current = current;
        task.progress.total = total;
        task.progress.percent = total > 0 ? Math.round((current / total) * 100) : 0;
        task.progress.message = message || `处理中... ${current}/${total}`;

        this.saveTasks();
        this.notifyProgress(taskId, task);
    }

    /**
     * 添加爬取结果
     */
    addResult(taskId, note) {
        const task = this.tasks.get(taskId);
        if (!task) return;

        task.results.notes.push(note);
        task.results.totalCollected = task.results.notes.length;

        this.saveTasks();
        this.notifyProgress(taskId, task);
    }

    /**
     * 添加媒体文件
     */
    addMediaFile(taskId, mediaFile) {
        const task = this.tasks.get(taskId);
        if (!task) return;

        task.results.mediaFiles.push(mediaFile);

        this.saveTasks();
        this.notifyProgress(taskId, task);
    }

    /**
     * 设置任务结果
     */
    setResults(taskId, results) {
        const task = this.tasks.get(taskId);
        if (!task) return;

        task.results = results;

        this.saveTasks();
        this.notifyProgress(taskId, task);
    }

    /**
     * 删除任务
     */
    deleteTask(taskId) {
        this.tasks.delete(taskId);
        this.progressListeners.delete(taskId);
        this.saveTasks();
    }

    /**
     * 添加进度监听器
     */
    addProgressListener(taskId, listener) {
        if (!this.progressListeners.has(taskId)) {
            this.progressListeners.set(taskId, new Set());
        }
        this.progressListeners.get(taskId).add(listener);

        // 立即发送当前状态
        const task = this.tasks.get(taskId);
        if (task) {
            listener(task);
        }

        // 返回取消监听的函数
        return () => {
            const listeners = this.progressListeners.get(taskId);
            if (listeners) {
                listeners.delete(listener);
            }
        };
    }

    /**
     * 通知进度更新
     */
    notifyProgress(taskId, task) {
        const listeners = this.progressListeners.get(taskId);
        if (listeners) {
            for (const listener of listeners) {
                try {
                    listener(task);
                } catch (error) {
                    console.error('[XHSTaskManager] 通知监听器失败:', error.message);
                }
            }
        }
    }

    /**
     * 清理旧任务
     */
    cleanupOldTasks(maxAge = 7 * 24 * 60 * 60 * 1000) {
        const now = Date.now();
        const toDelete = [];

        for (const [taskId, task] of this.tasks) {
            const createdAt = new Date(task.createdAt).getTime();
            if (now - createdAt > maxAge && task.status !== TaskStatus.RUNNING) {
                toDelete.push(taskId);
            }
        }

        for (const taskId of toDelete) {
            this.deleteTask(taskId);
        }

        return toDelete.length;
    }
}

// 导出单例实例
const taskManager = new XHSTaskManager();

export { XHSTaskManager, TaskStatus, taskManager };
export default taskManager;
