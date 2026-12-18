import { Column, DataType, ForeignKey, Model, Table } from "sequelize-typescript";
import { UserModel } from "../user/user.model";
import { TasksModel } from "../tasks/tasks.model";
import {
  ITaskAssignee,
  ITaskAssigneeSafeJSON,
  ITaskAssigneeJSON,
} from "../../interfaces/i.taskAssignee";
import { numberValidation } from "../../validations/number.valid";
import { ValidationException, ConflictException } from "../../exceptions/custom.exception";

@Table({
  tableName: "task_assignees",
  timestamps: true,
  underscored: true,
})
export class TaskAssigneesModel extends Model<TaskAssigneesModel> implements ITaskAssignee {
  @ForeignKey(() => TasksModel)
  @Column({
    type: DataType.INTEGER,
    primaryKey: true,
  })
  task_id!: number;

  @ForeignKey(() => UserModel)
  @Column({
    type: DataType.INTEGER,
    primaryKey: true,
  })
  user_id!: number;

  @Column({
    type: DataType.DATE,
    allowNull: false,
    defaultValue: DataType.NOW,
  })
  assigned_at?: Date;

  @Column({
    type: DataType.DATE,
    allowNull: false,
  })
  created_at?: Date;

  @Column({
    type: DataType.DATE,
    allowNull: false,
  })
  updated_at?: Date;

  /**
   * Create a new task assignee
   */
  static async createNewTaskAssignee(
    taskId: number,
    userId: number,
    assigned_at: Date = new Date(),
  ): Promise<TaskAssigneesModel> {
    // Validate task_id
    if (!numberValidation(taskId, 1)) {
      throw new ValidationException("Valid task_id is required (must be >= 1)", "task_id", taskId);
    }

    // Validate user_id
    if (!numberValidation(userId, 1)) {
      throw new ValidationException("Valid user_id is required (must be >= 1)", "user_id", userId);
    }

    // Check if the task-user combination already exists
    const existingAssignee = await TaskAssigneesModel.findOne({
      where: {
        task_id: taskId,
        user_id: userId,
      },
    });

    if (existingAssignee) {
      throw new ConflictException(
        "User is already assigned to this task",
        "TaskAssignee",
        "task_id,user_id",
      );
    }

    // Create and return the task assignee model instance
    return new TaskAssigneesModel({
      task_id: taskId,
      user_id: userId,
      assigned_at: assigned_at,
    });
  }

  /**
   * Update task assignee information with validation
   */
  async updateTaskAssignee(updateData: { assigned_at?: Date }): Promise<void> {
    // Update date field if provided
    if (updateData.assigned_at !== undefined) {
      this.assigned_at = updateData.assigned_at;
    }
  }

  /**
   * Validate task assignee data before saving
   */
  async validateTaskAssigneeData(): Promise<void> {
    if (!this.task_id || !numberValidation(this.task_id, 1)) {
      throw new ValidationException(
        "Valid task_id is required (must be >= 1)",
        "task_id",
        this.task_id,
      );
    }

    if (!this.user_id || !numberValidation(this.user_id, 1)) {
      throw new ValidationException(
        "Valid user_id is required (must be >= 1)",
        "user_id",
        this.user_id,
      );
    }
  }

  /**
   * Get task assignee summary
   */
  getSummary(): {
    taskId: number;
    userId: number;
    assignedAt: Date | undefined;
  } {
    return {
      taskId: this.task_id,
      userId: this.user_id,
      assignedAt: this.assigned_at,
    };
  }

  /**
   * Get task assignee data without sensitive information
   */
  toSafeJSON(): ITaskAssigneeSafeJSON {
    return {
      taskId: this.task_id,
      userId: this.user_id,
      assignedAt: this.assigned_at?.toISOString(),
    };
  }

  /**
   * Convert task assignee model to JSON representation
   */
  toJSON(): ITaskAssigneeJSON {
    return {
      task_id: this.task_id,
      user_id: this.user_id,
      assigned_at: this.assigned_at?.toISOString(),
    };
  }

  constructor(init?: Partial<ITaskAssignee>) {
    super();
    if (init) {
      Object.assign(this, init);
    }
  }
}

export { ITaskAssignee };
