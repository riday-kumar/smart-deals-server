const express = require("express");
const bodyParser = require("body-parser");
const cors = require("cors");
const jwt = require("jsonwebtoken");
require("dotenv").config();
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
const app = express();
const admin = require("firebase-admin");
const port = process.env.PORT || 5000;

// index.js
const decoded = Buffer.from(
  process.env.FIREBASE_SERVICE_KEY,
  "base64"
).toString("utf8");
const serviceAccount = JSON.parse(decoded);

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});

// middleware
//app.use(bodyParser.json());
app.use(express.json());
app.use(cors());

// custom middleware
const logger = (req, res, next) => {
  // console.log("logging information");
  next();
};

const verifyFireBaseToken = async (req, res, next) => {
  // console.log("in the verify middleware", req.headers.authorization);

  if (!req.headers.authorization) {
    // do not allow to go
    return res.status(401).send({ message: "unauthorized access" });
  }

  const token = req.headers.authorization.split(" ")[1];
  if (!token) {
    return res.status(401).send({ message: "Unauthorized access" });
  }

  try {
    const userInfo = await admin.auth().verifyIdToken(token);
    req.token_email = userInfo.email; // verified email want to get in the route handler
    // console.log("after token velidation", userInfo);
    next();
  } catch {
    // console.log("invalid token");
    return res.status(401).send({ message: "Unauthorized access" });
  }
};

const verifyJWTToken = (req, res, next) => {
  // console.log(req.headers);

  const authorization = req.headers.authorization;
  if (!authorization) {
    // do not allow to go
    return res.status(401).send({ message: "unauthorized access" });
  }

  const token = req.headers.authorization.split(" ")[1];
  if (!token) {
    return res.status(401).send({ message: "Unauthorized access" });
  }

  jwt.verify(token, process.env.JWT_SEC, (err, decoded) => {
    if (err) {
      res.status(401).send({ message: "Unauthorized access" });
    }

    req.token_email = decoded.email;
    next();
  });
};

app.get("/", (req, res) => {
  res.send("Hello World!");
});

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASSWORD}@cluster0.ivoyxep.mongodb.net/?appName=Cluster0`;

const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

async function run() {
  try {
    const database = client.db("smart_db");
    const productsCollection = database.collection("products");
    const bidsCollection = database.collection("bids");
    const usersCollection = database.collection("users");

    // JWT related APIs
    app.post("/getToken", (req, res) => {
      const loggedUser = req.body;
      const token = jwt.sign(loggedUser, process.env.JWT_SEC, {
        expiresIn: "1h",
      });
      res.send({ token: token });
    });

    // add user
    app.post("/users", async (req, res) => {
      const newUser = req.body;

      const email = req.body.email;
      const query = { email: email };
      const existingUser = await usersCollection.findOne(query); // we will find user has or not
      if (existingUser) {
        res.send({ msg: "user already exists. do not need to insert again" });
      } else {
        const result = await usersCollection.insertOne(newUser);
        res.send(result);
      }
    });

    // all product api
    app.get("/products", async (req, res) => {
      const projectFields = { title: 1, price_min: 1, category: 1, image: 1 };
      //   const cursor = productsCollection
      //     .find()
      //     .sort({ title: 1, price_min: 1 })
      //     .skip(2)
      //     .limit(5)
      //     .project(projectFields);
      //   console.log(req.query);
      const email = req.query.email;
      const query = {};

      if (email) {
        query.email = email;
      }

      const cursor = productsCollection.find(query);
      const result = await cursor.toArray();
      res.send(result);
    });

    // latest product get
    app.get("/latest-products", async (req, res) => {
      const cursor = productsCollection
        .find()
        .sort({ created_at: -1 })
        .limit(6);
      const result = await cursor.toArray();
      res.send(result);
    });

    // get One Product
    app.get("/products/:id", async (req, res) => {
      const { id } = req.params;

      const query = { _id: new ObjectId(id) };
      const result = await productsCollection.findOne(query);

      res.send(result);
    });

    // product create
    app.post("/products", verifyFireBaseToken, async (req, res) => {
      const newProduct = req.body;
      const result = await productsCollection.insertOne(newProduct);
      res.send(result);
    });

    // product update
    app.patch("/products/:id", async (req, res) => {
      const proId = new ObjectId(req.params.id);
      const filter = { _id: proId };

      const updatedProduct = req.body;
      const updatePro = {
        $set: updatedProduct,
      };

      const result = await productsCollection.updateOne(filter, updatePro);
      res.send(result);
    });

    // product delete
    app.delete("/products/:id", async (req, res) => {
      const proId = new ObjectId(req.params.id);
      const query = { _id: proId };
      const result = await productsCollection.deleteOne(query);
      res.send(result);
    });

    // bids related apis

    // here using JWT token middleware / verifyJWTToken diyeo korte paari
    app.get("/bids", verifyFireBaseToken, async (req, res) => {
      const email = req.query.email;
      const query = {};
      if (email) {
        if (email !== req.token_email) {
          return res.status(403).send({ message: "forbidden access" });
        }
        query.buyer_email = email;
      }

      const cursor = bidsCollection.find(query);
      const result = await cursor.toArray();
      res.send(result);
    });

    //  here using firebaseToken middleware
    // app.get("/bids", logger, verifyFireBaseToken, async (req, res) => {

    //   const email = req.query.email;
    //   const query = {};
    //   if (email) {
    //     if (email !== req.token_email) {
    //       return res.status(403).send({ message: "forbidden access" });
    //     }
    //     query.buyer_email = email;
    //   }

    //   const cursor = bidsCollection.find(query);
    //   const result = await cursor.toArray();
    //   res.send(result);
    // });

    // get 'all the bids' for 'Single product'
    app.get(
      "/products/bids/:productId",
      verifyFireBaseToken,
      async (req, res) => {
        const productId = req.params.productId;

        const query = { product: productId };

        const cursor = bidsCollection.find(query).sort({ bid_price: -1 });
        const result = await cursor.toArray();
        res.send(result);
      }
    );

    // insert bit
    app.post("/bids", async (req, res) => {
      const newBid = req.body;
      const result = await bidsCollection.insertOne(newBid);
      res.send(result);
    });

    // get all 'MY bids' using email
    // app.get("/bids", async (req, res) => {
    //   const query = {};
    //   if (req.query.email) {
    //     query.buyer_email = req.query.email;
    //   }
    //   const cursor = bidsCollection.find(query);
    //   const result = await cursor.toArray();
    //   res.send(result);
    // });

    // bid delete
    app.delete("/bids/:id", async (req, res) => {
      const id = new ObjectId(req.params.id);
      const query = { _id: id };
      const result = await bidsCollection.deleteOne(query);
      res.send(result);
    });

    // await client.db("admin").command({ ping: 1 });
    // console.log("You successfully connected to MongoDB!");
  } finally {
  }
}
run().catch(console.dir);

app.listen(port, () => {
  // console.log(`Server is running on port ${port}`);
});
