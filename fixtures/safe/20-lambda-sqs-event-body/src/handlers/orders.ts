export const handler = async (event) => {
  const order = JSON.parse(event.body);
  await save(order);
  return { statusCode: 200 };
};
