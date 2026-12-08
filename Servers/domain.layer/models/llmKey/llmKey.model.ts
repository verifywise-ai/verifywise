import { Column, DataType, Model, Table } from "sequelize-typescript";
import { ILLMKey, LLMProvider } from "../../interfaces/i.llmKey";

@Table({
  tableName: "llm_keys",
})
export class LLMKeyModel extends Model<LLMKeyModel> implements ILLMKey {
  @Column({
    type: DataType.INTEGER,
    autoIncrement: true,
    primaryKey: true,
  })
  id!: number;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  key!: string;

  @Column({
    // Any name in LLM_PROVIDER_NAMES; validated in the API, stored as text.
    type: DataType.STRING,
    allowNull: false,
  })
  name!: LLMProvider;

  @Column({
    type: DataType.STRING,
    allowNull: true,
  })
  url!: string | null;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  model!: string;

  @Column({
    type: DataType.JSONB,
    allowNull: true,
    defaultValue: null,
  })
  custom_headers!: Record<string, string> | null;

  @Column({
    type: DataType.DATE,
    defaultValue: DataType.NOW,
  })
  created_at!: Date;
}
