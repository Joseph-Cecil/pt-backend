import {Request, Response} from "express";
import User from "../models/user";

const getCurrentUser = async (req: Request, res: Response) => {
    try {
        const currentUser = await User.findOne({_id: req.userId});
        if(!currentUser) {
            return res.status(404).json({message: "User Not Found"});
        }

        res.json(currentUser)
    } catch (error) {
        console.log(error);
        return res.status(500).json({message: "Something went wrong"});
    }
}

const createCurrentUser = async (req: Request, res: Response) => {
    try {
        const {email} = req.body;
        const existingUser = await User.findOne({email});

        if(existingUser) {
            return res.status(200).json(existingUser);
        }

        const newUser = new User({ ...req.body, _id: req.userId });
        await newUser.save();

        res.status(201).json(newUser.toObject());


    } catch (error) {
        console.log(error);
        res.status(500).json({message: "Error Creating User"});
    }
};

    const updateCurrentUser =  async (req: Request, res: Response) => {
        try {
            const {name, phoneNumber, areaName, streetName, houseNumber} = req.body;
            const user = await User.findById(req.userId);

            if(!user){
                return res.status(404).json({message: "User Not Found"});
            }

            user.name = name;
            user.phoneNumber = phoneNumber;
            user.areaName = areaName;
            user.streetName = streetName;
            user.houseNumber = houseNumber;

            await user.save();

            res.send(user); 


        } catch (error) {
            console.log(error);
            res.status(500).json({message: "Error Updating User"})
        }
    }
export default {
    getCurrentUser,
    createCurrentUser,
    updateCurrentUser,
}