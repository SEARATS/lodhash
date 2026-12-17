const raw = "https://raw.githubusercontent.com/";
const common =
  raw + "alecjacobson/common-3d-test-models/8a4f8642acaf43f9cd7b67858a1502e1055ef202/data/";
export const models = {
  teapot: {
    sha256: "1b5396fedd74b577e32cef41146582c2f2e1a050d5b4915193c0ac1ad4187ed4",
    url: common + "teapot.obj",
  },
  cornell: {
    sha256: "2d22e1b8085edafdb0f28f5dc7c1274728ad17966782177698ce1869db4ed3d9",
    url:
      raw +
      "vaffeine/vulkano-raytracing/1d275c782849d2f3c4830d4cf02b7e37755b0fe0/assets/cornell-box.obj",
  },
  suzanne: {
    sha256: "d8684326f9bd8cfc24d3d302c1042fa16f63d2e66e49ed56b413fa20bed271e6",
    url: common + "suzanne.obj",
  },
  sponza: {
    sha256: "f8d898eb593a3d1aa6392a5734c3a881b33deaf157d7ba439ddc0df798cd04e2",
    url: "https://media.githubusercontent.com/media/hugoam/two/c610053aa22cd8f20994a9f0d2d961a03ef7a4ff/data/examples/04_sponza/models/sponza.obj",
  },
  spot: {
    sha256: "0738b5e8608fed74e5e8c7aa8dd0af97b4b74f9f6cbf7aac84cd7e40b2e44a75",
    url: common + "spot.obj",
  },
  benchy: {
    sha256: "6ab57f1c3f8e86bc3cbd302c6fa6270acf06277c6335454e922419c25d42e97e",
    url:
      raw +
      "CreativeTools/3DBenchy/b542785f9642ab39db8a778a0ccc934b3ebd829a/Single-part/3DBenchy.stl",
  },
  bunny: {
    sha256: "1eb35d1e21ce99e5ce911353b6be278990713448dd9e8f5c9387f9de39b32205",
    url: common + "stanford-bunny.obj",
  },
  dragon: {
    sha256: "66e88c99d4aa527f4dbb7b685293bd961bb9e802e3206cbfee1743c474119045",
    url:
      raw +
      "bln1234/WoSt/0e683e92f57dbd654325cb4f25419d4183fbc1b4/asset/meshes/stanford_dragon.obj",
  },
  armadillo: {
    sha256: "d2fd040334c12b16804fbcb9962391232cc24708244617f931baaa871210563e",
    url: common + "armadillo.obj",
  },
  elk: {
    sha256: "7f1229fd3de0b4fc0884bbbfbd056a57ff0cb0f7afd71b5168a84209cc585abb",
    url: raw + "CGAL/cgal/165b94d3d06d61593b8f450581360b31812047e7/Data/data/meshes/elk.off",
  },
  fertility: {
    sha256: "9fa2155bfd9b3060b7e190851100205ef367ccd0ea4154adee8b563568d49e7e",
    url: raw + "mbotsch/polyLaplace/afac846e00c231a17eeb398788bdecc6b5e93a6a/data/fertility.obj",
  },
  nefertiti: {
    sha256: "19e39748b145092878cc4faafd050505eb5991c5d3e497be2b4575673fa87968",
    url: common + "nefertiti.obj",
  },
  phlegmatic: {
    note: "No verified automatic download.",
    info: "https://www.dcgi.fel.cvut.cz/eg07/index.php?page=dragon",
  },
  david: {
    note: "Request access from Stanford.",
    info: "https://graphics.stanford.edu/projects/mich/3Darchive.html",
  },
};
