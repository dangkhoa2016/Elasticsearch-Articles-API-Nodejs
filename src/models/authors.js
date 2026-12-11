module.exports = function(sequelize, DataTypes) {
  const model = sequelize.define('authors', {
    id: {
      autoIncrement: true,
      type: DataTypes.INTEGER,
      allowNull: false,
      primaryKey: true
    },
    first_name: {
      type: DataTypes.STRING,
      allowNull: true
    },
    last_name: {
      type: DataTypes.STRING,
      allowNull: true
    }
  }, {
    sequelize,
    tableName: 'authors',
    timestamps: true,

    createdAt: 'created_at',
    updatedAt: 'updated_at',
  });

  model.prototype.full_name = function() {
    return [this.first_name, this.last_name].filter(name => typeof name === 'string' && name.trim()).map(name => name.trim()).join(' ');
  };

  return model;
};
