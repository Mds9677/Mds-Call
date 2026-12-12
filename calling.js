
window.addEventListener("mds-start-call", (event) => {
  const number = event.detail.number;
  console.log("Call requested");
});
