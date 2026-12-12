const express = require('express');
const router = express.Router();
const { validateId, validateResource } = require('../../security/content-validation');
router.param('id', validateId);
router.use(validateResource('authorships'));
const { getHandler, getOneHandler, postHandler, putOneHandler,
  patchOneHandler, deleteOneHandler } = require("./authorships.handlers");

router.route("/").get(getHandler).post(postHandler);
router.route("/:id").get(getOneHandler).put(putOneHandler).patch(patchOneHandler).delete(deleteOneHandler);

module.exports = router;
