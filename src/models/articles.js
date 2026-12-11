
module.exports = function (sequelize, DataTypes) {
  const model = sequelize.define('articles', {
    id: {
      autoIncrement: true,
      type: DataTypes.INTEGER,
      allowNull: false,
      primaryKey: true
    },
    title: {
      type: DataTypes.STRING,
      allowNull: true
    },
    content: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    published_on: {
      type: DataTypes.DATEONLY,
      allowNull: true
    },
    abstract: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    url: {
      type: DataTypes.STRING,
      allowNull: true
    },
    shares: {
      type: DataTypes.INTEGER,
      allowNull: true
    }
  }, {
    sequelize,
    tableName: 'articles',
    timestamps: true,

    createdAt: 'created_at',
    updatedAt: 'updated_at'
  });

  model.prototype.as_indexed_json = async function (transaction) {
    const document = this.dataValues;
    const categories = await this.getCategories({ transaction }).then(records => records.map(category => category.title));
    const authors = await this.getAuthors({ transaction }).then(records => records.map(author => ({ full_name: author.full_name() })));
    const comments = await this.getComments({ transaction }).then(records => records.map(comment => comment.as_indexed_json()));

    return { ...document, categories, authors, comments };
  };


  return model;
};
